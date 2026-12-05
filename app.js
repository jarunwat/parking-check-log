const STORAGE_KEY = "parking_check_log_v1";

const THAI_MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];

const THAI_WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

/** Format a local Date object to YYYY-MM-DD. */
function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Generate a safe unique ID even on file:// origins where crypto.randomUUID may be unavailable. */
function makeId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `v_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/** Normalize a license plate string for reliable matching (ignores spaces and case). */
function normalizePlate(plate) {
  return String(plate || "")
    .trim()
    .replace(/\s+/g, "")
    .toLowerCase();
}

/** Format display plate cleanly with single spaces. */
function cleanPlateDisplay(plate) {
  return String(plate || "")
    .trim()
    .replace(/\s+/g, " ");
}

/** Format YYYY-MM-DD into short Thai date like "5 ธ.ค.". */
function formatThaiShortDate(iso) {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-").map(Number);
  const shortMonths = [
    "ม.ค.",
    "ก.พ.",
    "มี.ค.",
    "เม.ย.",
    "พ.ค.",
    "มิ.ย.",
    "ก.ค.",
    "ส.ค.",
    "ก.ย.",
    "ต.ค.",
    "พ.ย.",
    "ธ.ค.",
  ];
  return `${d} ${shortMonths[(m - 1) % 12]} ${y + 543}`;
}

const todayISO = toISODate(new Date());

const state = {
  vehicles: [],
  activeDate: todayISO,
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(), // 0-11
  activeTab: "grid",
  filterType: "all",
  searchQuery: "",
  editingVehicleId: null,
};

// DOM References
const els = {
  todayLabel: document.getElementById("todayLabel"),
  statTodayCount: document.getElementById("statTodayCount"),
  statNewTodayCount: document.getElementById("statNewTodayCount"),
  statTotalVehicles: document.getElementById("statTotalVehicles"),
  statRegularCount: document.getElementById("statRegularCount"),
  activeDateInput: document.getElementById("activeDateInput"),
  btnJumpToday: document.getElementById("btnJumpToday"),
  plateSearchInput: document.getElementById("plateSearchInput"),
  btnClearSearch: document.getElementById("btnClearSearch"),
  instantResult: document.getElementById("instantResult"),
  tabGrid: document.getElementById("tabGrid"),
  tabToday: document.getElementById("tabToday"),
  viewGrid: document.getElementById("viewGrid"),
  viewToday: document.getElementById("viewToday"),
  typeFilter: document.getElementById("typeFilter"),
  monthNav: document.getElementById("monthNav"),
  btnPrevMonth: document.getElementById("btnPrevMonth"),
  btnNextMonth: document.getElementById("btnNextMonth"),
  monthLabel: document.getElementById("monthLabel"),
  gridHead: document.getElementById("gridHead"),
  gridBody: document.getElementById("gridBody"),
  emptyGridState: document.getElementById("emptyGridState"),
  todayCardsList: document.getElementById("todayCardsList"),
  emptyTodayState: document.getElementById("emptyTodayState"),
  btnDemo: document.getElementById("btnDemo"),
  btnExportCsv: document.getElementById("btnExportCsv"),
  btnBackup: document.getElementById("btnBackup"),
  inputRestore: document.getElementById("inputRestore"),
  vehicleModal: document.getElementById("vehicleModal"),
  vehicleModalForm: document.getElementById("vehicleModalForm"),
  modalPlateTitle: document.getElementById("modalPlateTitle"),
  editPlateInput: document.getElementById("editPlateInput"),
  editTypeInput: document.getElementById("editTypeInput"),
  editNoteInput: document.getElementById("editNoteInput"),
  modalHistoryCount: document.getElementById("modalHistoryCount"),
  modalHistoryList: document.getElementById("modalHistoryList"),
  btnDeleteVehicle: document.getElementById("btnDeleteVehicle"),
  btnCloseModal: document.getElementById("btnCloseModal"),
  btnCancelModal: document.getElementById("btnCancelModal"),
  toast: document.getElementById("toast"),
};

let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

/** Normalize an incoming stored/restored vehicle record. */
function normalizeVehicleRecord(v) {
  return {
    id: v.id || makeId(),
    plate: cleanPlateDisplay(v.plate),
    type: v.type === "regular" ? "regular" : "new",
    note: v.note || "",
    firstSeen: v.firstSeen || todayISO,
    dates: Array.isArray(v.dates) ? [...new Set(v.dates)].sort() : [],
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.vehicles)) {
      state.vehicles = parsed.vehicles.map(normalizeVehicleRecord);
    }
  } catch (err) {
    console.error("Failed to load localStorage:", err);
  }
}

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ vehicles: state.vehicles })
  );
}

function isNewBadge(vehicle) {
  return vehicle.type === "new";
}

function isCheckedOn(vehicle, isoDate) {
  return vehicle.dates.includes(isoDate);
}

function toggleCheckDate(vehicleId, isoDate) {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v) return;

  const idx = v.dates.indexOf(isoDate);
  if (idx >= 0) {
    v.dates.splice(idx, 1);
    showToast(`ยกเลิกติ๊ก ${v.plate} วันที่ ${formatThaiShortDate(isoDate)}`);
  } else {
    v.dates.push(isoDate);
    v.dates.sort();
    showToast(`ติ๊กมาจอดแล้ว: ${v.plate}`);
  }
  saveState();
  renderAll();
}

function addVehicleAndCheck(plateRaw, type, note, isoDate) {
  const displayPlate = cleanPlateDisplay(plateRaw);
  const norm = normalizePlate(displayPlate);
  if (!norm) {
    showToast("กรุณากรอกเลขทะเบียนรถก่อนครับ");
    return;
  }

  const duplicate = state.vehicles.find((v) => normalizePlate(v.plate) === norm);
  if (duplicate) {
    if (!isCheckedOn(duplicate, isoDate)) {
      duplicate.dates.push(isoDate);
      duplicate.dates.sort();
      saveState();
    }
    showToast(`รถทะเบียน ${duplicate.plate} มีในสมุดแล้ว — ติ๊กมาจอดให้เรียบร้อย`);
    els.plateSearchInput.value = "";
    state.searchQuery = "";
    renderAll();
    return;
  }

  const newVehicle = {
    id: makeId(),
    plate: displayPlate,
    type: type === "regular" ? "regular" : "new",
    note: (note || "").trim(),
    firstSeen: isoDate,
    dates: [isoDate],
  };

  state.vehicles.unshift(newVehicle);
  saveState();
  els.plateSearchInput.value = "";
  state.searchQuery = "";
  showToast(`เพิ่มคันใหม่ "${displayPlate}" และติ๊กมาวันนี้แล้ว!`);
  renderAll();
}

function getFilteredVehicles() {
  const queryNorm = normalizePlate(state.searchQuery);

  return state.vehicles.filter((v) => {
    if (queryNorm) {
      const matchPlate = normalizePlate(v.plate).includes(queryNorm);
      const matchNote = (v.note || "").toLowerCase().includes(state.searchQuery.trim().toLowerCase());
      if (!matchPlate && !matchNote) return false;
    }

    if (state.filterType === "regular" && v.type !== "regular") return false;
    if (state.filterType === "new" && v.type !== "new") return false;
    if (state.filterType === "checked-active" && !isCheckedOn(v, state.activeDate)) return false;

    return true;
  });
}

function renderStats() {
  const d = state.activeDate;
  els.todayLabel.textContent = formatThaiShortDate(d);

  const checkedToday = state.vehicles.filter((v) => isCheckedOn(v, d));
  const newToday = state.vehicles.filter((v) => v.firstSeen === d && isCheckedOn(v, d));
  const regularCount = state.vehicles.filter((v) => v.type === "regular").length;

  els.statTodayCount.textContent = String(checkedToday.length);
  els.statNewTodayCount.textContent = String(newToday.length);
  els.statTotalVehicles.textContent = String(state.vehicles.length);
  els.statRegularCount.textContent = String(regularCount);
}

function renderInstantResult() {
  const raw = state.searchQuery.trim();
  els.btnClearSearch.hidden = !raw;

  if (!raw) {
    els.instantResult.hidden = true;
    els.instantResult.innerHTML = "";
    return;
  }

  const norm = normalizePlate(raw);
  const matches = state.vehicles.filter(
    (v) =>
      normalizePlate(v.plate).includes(norm) ||
      (v.note || "").toLowerCase().includes(raw.toLowerCase())
  );

  const exactMatch = state.vehicles.find((v) => normalizePlate(v.plate) === norm);

  const container = document.createElement("div");

  if (matches.length > 0) {
    const list = document.createElement("div");
    list.className = "instant-match-list";

    matches.slice(0, 6).forEach((v) => {
      const checked = isCheckedOn(v, state.activeDate);
      const row = document.createElement("div");
      row.className = "instant-match-item";

      const info = document.createElement("div");
      info.className = "match-info";

      const plateSpan = document.createElement("span");
      plateSpan.className = "plate-pill";
      plateSpan.textContent = v.plate;

      const typeBadge = document.createElement("span");
      typeBadge.className = `badge ${isNewBadge(v) ? "badge-new" : "badge-regular"}`;
      typeBadge.textContent = isNewBadge(v) ? "คันใหม่ / ขาจร" : "ขาประจำ";

      const countSpan = document.createElement("span");
      countSpan.style.fontSize = "0.85rem";
      countSpan.style.color = "#475569";
      const lastDate = v.dates.length ? formatThaiShortDate(v.dates[v.dates.length - 1]) : "ยังไม่เคยติ๊ก";
      countSpan.textContent = `${v.note ? `${v.note} • ` : ""}เคยมา ${v.dates.length} วัน (ล่าสุด: ${lastDate})`;

      info.append(plateSpan, typeBadge, countSpan);

      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "6px";

      const tickBtn = document.createElement("button");
      tickBtn.type = "button";
      tickBtn.className = checked ? "btn btn-secondary" : "btn btn-success";
      tickBtn.textContent = checked ? "✓ ติ๊กแล้ววันนี้ (กดเพื่อยกเลิก)" : "✓ ติ๊กมาจอดวันนี้";
      tickBtn.addEventListener("click", () => toggleCheckDate(v.id, state.activeDate));

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-ghost";
      editBtn.textContent = "แก้ไข";
      editBtn.addEventListener("click", () => openVehicleModal(v.id));

      actions.append(tickBtn, editBtn);
      row.append(info, actions);
      list.appendChild(row);
    });

    container.appendChild(list);
  }

  // If no exact match exists, offer quick "Add New Vehicle" banner
  if (!exactMatch) {
    const newBox = document.createElement("div");
    newBox.className = "instant-new-box";
    if (matches.length > 0) {
      newBox.style.marginTop = "10px";
    }

    const left = document.createElement("div");
    const title = document.createElement("div");
    title.className = "instant-new-title";
    title.textContent =
      matches.length === 0
        ? `✨ คันใหม่! ยังไม่เคยพบ "${cleanPlateDisplay(raw)}" ในสมุดทะเบียน`
        : `+ ถ้าไม่ใช่คันด้านบน เพิ่ม "${cleanPlateDisplay(raw)}" เป็นคันใหม่ได้เลย`;

    const inputs = document.createElement("div");
    inputs.className = "instant-new-inputs";

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.placeholder = "หมายเหตุ (เช่น ชื่อ/สีรถ/ร้าน)";
    noteInput.id = "quickNewNote";

    const typeSelect = document.createElement("select");
    typeSelect.id = "quickNewType";
    typeSelect.innerHTML = `
      <option value="new">คันใหม่ / ขาจร</option>
      <option value="regular">ขาประจำ</option>
    `;

    inputs.append(noteInput, typeSelect);
    left.append(title, inputs);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary";
    addBtn.textContent = `+ เพิ่ม "${cleanPlateDisplay(raw)}" และติ๊กมาวันนี้`;
    addBtn.addEventListener("click", () => {
      addVehicleAndCheck(raw, typeSelect.value, noteInput.value, state.activeDate);
    });

    newBox.append(left, addBtn);
    container.appendChild(newBox);
  }

  els.instantResult.innerHTML = "";
  els.instantResult.appendChild(container);
  els.instantResult.hidden = false;
}

function renderMonthGrid() {
  const year = state.viewYear;
  const month = state.viewMonth;
  els.monthLabel.textContent = `${THAI_MONTHS[month]} ${year + 543}`;

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const vehicles = getFilteredVehicles();

  // Build Header
  els.gridHead.innerHTML = "";
  const headRow = document.createElement("tr");

  const plateTh = document.createElement("th");
  plateTh.className = "sticky-col";
  plateTh.textContent = `ทะเบียนรถ (${vehicles.length} คัน)`;
  headRow.appendChild(plateTh);

  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;

  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${monthPrefix}-${String(day).padStart(2, "0")}`;
    const weekday = THAI_WEEKDAYS[new Date(year, month, day).getDay()];

    const th = document.createElement("th");
    th.className = "day-header";
    if (iso === state.activeDate) {
      th.classList.add("is-active-day");
    }
    th.title = `คลิกเพื่อเลือกวันที่ ${formatThaiShortDate(iso)}`;
    th.style.cursor = "pointer";
    th.innerHTML = `${day}<small>${weekday}</small>`;
    th.addEventListener("click", () => {
      state.activeDate = iso;
      els.activeDateInput.value = iso;
      renderAll();
    });
    headRow.appendChild(th);
  }

  const sumTh = document.createElement("th");
  sumTh.className = "sum-col";
  sumTh.textContent = "รวมเดือนนี้";
  headRow.appendChild(sumTh);

  els.gridHead.appendChild(headRow);

  // Build Body
  els.gridBody.innerHTML = "";

  if (vehicles.length === 0) {
    els.emptyGridState.hidden = false;
    return;
  }
  els.emptyGridState.hidden = true;

  vehicles.forEach((v) => {
    const tr = document.createElement("tr");

    // Sticky Plate Cell
    const plateTd = document.createElement("td");
    plateTd.className = "sticky-col";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "plate-cell-btn";
    btn.title = "คลิกเพื่อแก้ไขข้อมูลหรือดูประวัติรถคันนี้";
    btn.addEventListener("click", () => openVehicleModal(v.id));

    const mainLine = document.createElement("div");
    mainLine.className = "plate-main";

    const plateTxt = document.createElement("span");
    plateTxt.textContent = v.plate;

    const badge = document.createElement("span");
    badge.className = `badge ${isNewBadge(v) ? "badge-new" : "badge-regular"}`;
    badge.textContent = isNewBadge(v) ? "ใหม่" : "ประจำ";

    mainLine.append(plateTxt, badge);
    btn.appendChild(mainLine);

    if (v.note) {
      const noteDiv = document.createElement("div");
      noteDiv.className = "plate-note";
      noteDiv.textContent = v.note;
      btn.appendChild(noteDiv);
    }

    plateTd.appendChild(btn);
    tr.appendChild(plateTd);

    let monthSum = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${monthPrefix}-${String(day).padStart(2, "0")}`;
      const checked = isCheckedOn(v, iso);
      if (checked) monthSum++;

      const td = document.createElement("td");
      if (iso === state.activeDate) {
        td.classList.add("is-active-day");
      }

      const tickBtn = document.createElement("button");
      tickBtn.type = "button";
      tickBtn.className = `tick-btn${checked ? " is-checked" : ""}`;
      tickBtn.textContent = checked ? "✓" : "·";
      tickBtn.setAttribute(
        "aria-label",
        `${v.plate} วันที่ ${day} ${checked ? "มาจอดแล้ว" : "ยังไม่ติ๊ก"}`
      );
      tickBtn.addEventListener("click", () => toggleCheckDate(v.id, iso));

      td.appendChild(tickBtn);
      tr.appendChild(td);
    }

    const sumTd = document.createElement("td");
    sumTd.className = "sum-col";
    sumTd.textContent = `${monthSum}`;
    tr.appendChild(sumTd);

    els.gridBody.appendChild(tr);
  });
}

function renderTodayCards() {
  const vehicles = getFilteredVehicles();
  els.todayCardsList.innerHTML = "";

  if (vehicles.length === 0) {
    els.emptyTodayState.hidden = false;
    return;
  }
  els.emptyTodayState.hidden = true;

  // Sort checked items first, then alphabetically
  const sorted = [...vehicles].sort((a, b) => {
    const aChecked = isCheckedOn(a, state.activeDate) ? 0 : 1;
    const bChecked = isCheckedOn(b, state.activeDate) ? 0 : 1;
    if (aChecked !== bChecked) return aChecked - bChecked;
    return a.plate.localeCompare(b.plate, "th");
  });

  sorted.forEach((v) => {
    const checked = isCheckedOn(v, state.activeDate);
    const card = document.createElement("div");
    card.className = `today-card${checked ? " checked" : ""}`;

    const left = document.createElement("div");
    const title = document.createElement("div");
    title.className = "today-card-title";

    const plateBtn = document.createElement("button");
    plateBtn.type = "button";
    plateBtn.className = "plate-cell-btn";
    plateBtn.style.width = "auto";
    const platePill = document.createElement("span");
    platePill.className = "plate-pill";
    platePill.textContent = v.plate;
    plateBtn.appendChild(platePill);
    plateBtn.addEventListener("click", () => openVehicleModal(v.id));

    const typeBadge = document.createElement("span");
    typeBadge.className = `badge ${isNewBadge(v) ? "badge-new" : "badge-regular"}`;
    typeBadge.textContent = isNewBadge(v) ? "คันใหม่" : "ขาประจำ";

    title.append(plateBtn, typeBadge);

    const meta = document.createElement("div");
    meta.className = "today-card-meta";
    meta.textContent = `${v.note ? `${v.note} • ` : ""}สะสมทั้งหมด ${v.dates.length} วัน`;

    left.append(title, meta);

    const tickBtn = document.createElement("button");
    tickBtn.type = "button";
    tickBtn.className = checked ? "btn btn-success" : "btn btn-secondary";
    tickBtn.textContent = checked ? "✓ มาแล้ว" : "ติ๊กมา";
    tickBtn.addEventListener("click", () => toggleCheckDate(v.id, state.activeDate));

    card.append(left, tickBtn);
    els.todayCardsList.appendChild(card);
  });
}

function openVehicleModal(vehicleId) {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v) return;

  state.editingVehicleId = v.id;
  els.modalPlateTitle.textContent = v.plate;
  els.editPlateInput.value = v.plate;
  els.editTypeInput.value = v.type;
  els.editNoteInput.value = v.note || "";
  els.modalHistoryCount.textContent = String(v.dates.length);

  els.modalHistoryList.innerHTML = "";
  if (v.dates.length === 0) {
    els.modalHistoryList.textContent = "ยังไม่มีประวัติวันจอด";
  } else {
    [...v.dates]
      .reverse()
      .forEach((iso) => {
        const chip = document.createElement("span");
        chip.className = "history-chip";
        chip.textContent = formatThaiShortDate(iso);
        els.modalHistoryList.appendChild(chip);
      });
  }

  els.vehicleModal.showModal();
}

function loadDemoData() {
  const base = new Date(state.activeDate + "T00:00:00");
  const d0 = toISODate(base);
  const d1 = toISODate(new Date(base.getFullYear(), base.getMonth(), Math.max(1, base.getDate() - 1)));
  const d2 = toISODate(new Date(base.getFullYear(), base.getMonth(), Math.max(1, base.getDate() - 2)));
  const d3 = toISODate(new Date(base.getFullYear(), base.getMonth(), Math.max(1, base.getDate() - 4)));

  const samples = [
    {
      plate: "กข 1234 กทม",
      type: "regular",
      note: "เก๋งขาว คุณสมชาย (รายเดือน)",
      firstSeen: d3,
      dates: [d3, d2, d1, d0],
    },
    {
      plate: "บษ 8899 นนทบุรี",
      type: "regular",
      note: "กระบะดำ ร้านกาแฟ",
      firstSeen: d3,
      dates: [d3, d1, d0],
    },
    {
      plate: "1กก 4567 กทม",
      type: "regular",
      note: "SUV เทา พี่แอน",
      firstSeen: d2,
      dates: [d2, d1],
    },
    {
      plate: "7กท 9090 กทม",
      type: "new",
      note: "รถส่งของ (มาครั้งแรก)",
      firstSeen: d0,
      dates: [d0],
    },
  ];

  let added = 0;
  samples.forEach((s) => {
    const exists = state.vehicles.some(
      (v) => normalizePlate(v.plate) === normalizePlate(s.plate)
    );
    if (!exists) {
      state.vehicles.push({
        id: makeId(),
        ...s,
        dates: [...new Set(s.dates)].sort(),
      });
      added++;
    }
  });

  saveState();
  renderAll();
  showToast(added > 0 ? `เพิ่มรถตัวอย่าง ${added} คันเรียบร้อย` : "มีรถตัวอย่างอยู่ในสมุดครบแล้วครับ");
}

function exportCsv() {
  if (state.vehicles.length === 0) {
    showToast("ยังไม่มีข้อมูลรถให้ส่งออกครับ");
    return;
  }

  const year = state.viewYear;
  const month = state.viewMonth;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;

  const headers = ["ทะเบียนรถ", "ประเภท", "หมายเหตุ"];
  for (let day = 1; day <= daysInMonth; day++) {
    headers.push(`${day}/${month + 1}/${year + 543}`);
  }
  headers.push("รวมทั้งเดือน");

  const rows = [headers];

  state.vehicles.forEach((v) => {
    const row = [
      v.plate,
      v.type === "regular" ? "ขาประจำ" : "คันใหม่/ขาจร",
      v.note || "",
    ];
    let sum = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${monthPrefix}-${String(day).padStart(2, "0")}`;
      const yes = isCheckedOn(v, iso);
      if (yes) sum++;
      row.push(yes ? "✓" : "");
    }
    row.push(String(sum));
    rows.push(row);
  });

  const csvContent = rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");

  // UTF-8 BOM for proper Thai rendering in Microsoft Excel
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `parking-log-${monthPrefix}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("ดาวน์โหลดไฟล์ CSV เรียบร้อย เปิดใน Excel ได้เลย");
}

function backupJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    vehicles: state.vehicles,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `parking-backup-${todayISO}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("สำรองข้อมูลเป็นไฟล์ JSON แล้ว");
}

function restoreJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      if (!Array.isArray(parsed.vehicles)) {
        throw new Error("Invalid backup format");
      }
      state.vehicles = parsed.vehicles.map(normalizeVehicleRecord);
      saveState();
      renderAll();
      showToast(`กู้คืนข้อมูลสำเร็จ (${state.vehicles.length} คัน)`);
    } catch {
      showToast("ไฟล์สำรองไม่ถูกต้อง กรุณาเลือกไฟล์ .json ที่ส่งออกจากแอปนี้");
    }
  };
  reader.readAsText(file);
}

function renderAll() {
  renderStats();
  renderInstantResult();
  renderMonthGrid();
  renderTodayCards();
}

function bindEvents() {
  els.activeDateInput.value = state.activeDate;

  els.activeDateInput.addEventListener("change", () => {
    if (!els.activeDateInput.value) return;
    state.activeDate = els.activeDateInput.value;
    const [y, m] = state.activeDate.split("-").map(Number);
    state.viewYear = y;
    state.viewMonth = m - 1;
    renderAll();
  });

  els.btnJumpToday.addEventListener("click", () => {
    state.activeDate = todayISO;
    els.activeDateInput.value = todayISO;
    const now = new Date();
    state.viewYear = now.getFullYear();
    state.viewMonth = now.getMonth();
    renderAll();
  });

  els.plateSearchInput.addEventListener("input", () => {
    state.searchQuery = els.plateSearchInput.value;
    renderAll();
  });

  els.btnClearSearch.addEventListener("click", () => {
    els.plateSearchInput.value = "";
    state.searchQuery = "";
    els.plateSearchInput.focus();
    renderAll();
  });

  els.tabGrid.addEventListener("click", () => {
    state.activeTab = "grid";
    els.tabGrid.classList.add("active");
    els.tabToday.classList.remove("active");
    els.tabGrid.setAttribute("aria-selected", "true");
    els.tabToday.setAttribute("aria-selected", "false");
    els.viewGrid.hidden = false;
    els.viewToday.hidden = true;
    els.monthNav.hidden = false;
  });

  els.tabToday.addEventListener("click", () => {
    state.activeTab = "today";
    els.tabToday.classList.add("active");
    els.tabGrid.classList.remove("active");
    els.tabToday.setAttribute("aria-selected", "true");
    els.tabGrid.setAttribute("aria-selected", "false");
    els.viewGrid.hidden = true;
    els.viewToday.hidden = false;
    els.monthNav.hidden = true;
  });

  els.typeFilter.addEventListener("change", () => {
    state.filterType = els.typeFilter.value;
    renderAll();
  });

  els.btnPrevMonth.addEventListener("click", () => {
    state.viewMonth -= 1;
    if (state.viewMonth < 0) {
      state.viewMonth = 11;
      state.viewYear -= 1;
    }
    renderMonthGrid();
  });

  els.btnNextMonth.addEventListener("click", () => {
    state.viewMonth += 1;
    if (state.viewMonth > 11) {
      state.viewMonth = 0;
      state.viewYear += 1;
    }
    renderMonthGrid();
  });

  els.btnDemo.addEventListener("click", loadDemoData);
  els.btnExportCsv.addEventListener("click", exportCsv);
  els.btnBackup.addEventListener("click", backupJson);

  els.inputRestore.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) {
      restoreJson(file);
      e.target.value = "";
    }
  });

  // Modal events
  const closeModal = () => els.vehicleModal.close();
  els.btnCloseModal.addEventListener("click", closeModal);
  els.btnCancelModal.addEventListener("click", closeModal);

  els.vehicleModalForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = state.vehicles.find((item) => item.id === state.editingVehicleId);
    if (!v) return;

    const nextPlate = cleanPlateDisplay(els.editPlateInput.value);
    const conflict = state.vehicles.find(
      (item) =>
        item.id !== v.id &&
        normalizePlate(item.plate) === normalizePlate(nextPlate)
    );
    if (conflict) {
      showToast(`ทะเบียน ${conflict.plate} มีอยู่ในระบบแล้ว`);
      return;
    }

    v.plate = nextPlate;
    v.type = els.editTypeInput.value === "regular" ? "regular" : "new";
    v.note = els.editNoteInput.value.trim();
    saveState();
    closeModal();
    renderAll();
    showToast(`บันทึกข้อมูล ${v.plate} แล้ว`);
  });

  els.btnDeleteVehicle.addEventListener("click", () => {
    const v = state.vehicles.find((item) => item.id === state.editingVehicleId);
    if (!v) return;
    state.vehicles = state.vehicles.filter((item) => item.id !== v.id);
    saveState();
    closeModal();
    renderAll();
    showToast(`ลบรถ ${v.plate} ออกจากสมุดแล้ว`);
  });
}

loadState();
bindEvents();
renderAll();
