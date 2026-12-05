const STORAGE_KEY = "parking_check_log_v1";
const LAST_CLOUD_UID_KEY = "parking_check_log_cloud_uid";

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

const VEHICLE_KINDS = [
  { key: "car", label: "รถยนต์", groupLabel: "รถยนต์", icon: "🚗", badgeClass: "badge-car", groupClass: "is-car" },
  { key: "motorcycle", label: "มอไซค์", groupLabel: "มอเตอร์ไซค์", icon: "🏍️", badgeClass: "badge-moto", groupClass: "is-moto" },
  { key: "red_plate", label: "ป้ายแดง", groupLabel: "ป้ายแดง", icon: "🔴", badgeClass: "badge-red-plate", groupClass: "is-red-plate" },
  { key: "tricycle", label: "สามล้อ", groupLabel: "สามล้อ", icon: "🛺", badgeClass: "badge-tricycle", groupClass: "is-tricycle" },
  { key: "no_plate", label: "ไม่มีทะเบียน", groupLabel: "ไม่มีทะเบียน", icon: "📝", badgeClass: "badge-no-plate", groupClass: "is-no-plate" },
];
const VEHICLE_KIND_MAP = Object.fromEntries(VEHICLE_KINDS.map((k) => [k.key, k]));

/** Extract the main registration digit group from a plate (e.g., "1กข 1234 กทม" -> "1234"). */
function extractPlateMainDigits(plate) {
  const clean = cleanPlateDisplay(plate);
  const digitGroups = clean.match(/\d+/g);
  if (!digitGroups || digitGroups.length === 0) return "";
  return digitGroups[digitGroups.length - 1];
}

/** Detect vehicle kind from plate text (3-digit -> motorcycle, red-plate / tricycle / no-plate patterns). */
function detectVehicleKind(plate) {
  const clean = cleanPlateDisplay(plate);
  if (!clean) return "car";
  if (/สามล้อ|ซาเล้ง/.test(clean)) return "tricycle";
  if (/ป้ายแดง/.test(clean) || /^[ก-ฮ][\s-]*\d{1,4}(\s|$)/.test(clean)) return "red_plate";
  const mainDigits = extractPlateMainDigits(clean);
  if (!mainDigits) return "no_plate";
  return mainDigits.length === 3 ? "motorcycle" : "car";
}

function normalizeVehicleKind(kind, plate) {
  if (VEHICLE_KIND_MAP[kind]) return kind;
  return detectVehicleKind(plate);
}

function getVehicleKindMeta(kind) {
  return VEHICLE_KIND_MAP[kind] || VEHICLE_KIND_MAP.car;
}

function createKindBadge(kind) {
  const meta = getVehicleKindMeta(kind);
  const badge = document.createElement("span");
  badge.className = `badge ${meta.badgeClass}`;
  badge.textContent = `${meta.icon} ${meta.label}`;
  return badge;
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
  filterKind: "all",
  searchQuery: "",
  quickNewKindOverride: null,
  duplicateWarning: null,
  editingVehicleId: null,
  cloudUser: null,
  cloudReady: false,
  cloudSyncing: false,
  cloudFromCache: false,
  handledInitialSnapshot: false,
  preAuthLocalVehicles: [],
  pendingLocalMerge: [],
  authMode: "login",
};

let cloudApi = null;

// DOM References
const els = {
  btnCloudAuth: document.getElementById("btnCloudAuth"),
  cloudUserPill: document.getElementById("cloudUserPill"),
  cloudStatusDot: document.getElementById("cloudStatusDot"),
  cloudUserLabel: document.getElementById("cloudUserLabel"),
  btnCloudSignOut: document.getElementById("btnCloudSignOut"),
  localMergeBanner: document.getElementById("localMergeBanner"),
  localMergeText: document.getElementById("localMergeText"),
  btnMergeLocalToCloud: document.getElementById("btnMergeLocalToCloud"),
  btnDismissMerge: document.getElementById("btnDismissMerge"),
  authModal: document.getElementById("authModal"),
  btnCloseAuthModal: document.getElementById("btnCloseAuthModal"),
  btnGoogleSignIn: document.getElementById("btnGoogleSignIn"),
  emailAuthForm: document.getElementById("emailAuthForm"),
  authModeLogin: document.getElementById("authModeLogin"),
  authModeRegister: document.getElementById("authModeRegister"),
  authEmailInput: document.getElementById("authEmailInput"),
  authPasswordInput: document.getElementById("authPasswordInput"),
  authErrorMsg: document.getElementById("authErrorMsg"),
  btnEmailAuthSubmit: document.getElementById("btnEmailAuthSubmit"),
  todayLabel: document.getElementById("todayLabel"),
  statTodayCount: document.getElementById("statTodayCount"),
  statTodayBreakdown: document.getElementById("statTodayBreakdown"),
  statNewTodayCount: document.getElementById("statNewTodayCount"),
  statNewBreakdown: document.getElementById("statNewBreakdown"),
  statTotalVehicles: document.getElementById("statTotalVehicles"),
  statTotalBreakdown: document.getElementById("statTotalBreakdown"),
  activeDateInput: document.getElementById("activeDateInput"),
  btnJumpToday: document.getElementById("btnJumpToday"),
  plateSearchInput: document.getElementById("plateSearchInput"),
  btnClearSearch: document.getElementById("btnClearSearch"),
  instantResult: document.getElementById("instantResult"),
  tabGrid: document.getElementById("tabGrid"),
  tabToday: document.getElementById("tabToday"),
  viewGrid: document.getElementById("viewGrid"),
  viewToday: document.getElementById("viewToday"),
  kindFilterBtns: Array.from(document.querySelectorAll(".kind-filter-btn")),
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
  editKindInput: document.getElementById("editKindInput"),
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
  const plate = cleanPlateDisplay(v.plate);
  const updatedAtMs =
    v.updatedAt && typeof v.updatedAt.toMillis === "function"
      ? v.updatedAt.toMillis()
      : typeof v.updatedAtMs === "number"
        ? v.updatedAtMs
        : 0;
  return {
    id: v.id || makeId(),
    plate,
    plateNorm: normalizePlate(plate),
    vehicleKind: normalizeVehicleKind(v.vehicleKind, plate),
    type: v.type === "regular" ? "regular" : "new",
    note: v.note || "",
    firstSeen: v.firstSeen || todayISO,
    dates: Array.isArray(v.dates) ? [...new Set(v.dates)].sort() : [],
    updatedAtMs,
  };
}

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ vehicles: state.vehicles })
  );
}

function syncVehicleUpsert(vehicle) {
  vehicle.plateNorm = normalizePlate(vehicle.plate);
  vehicle.updatedAtMs = Date.now();
  saveState();
  if (state.cloudUser && cloudApi) {
    cloudApi.saveVehicleToCloud(state.cloudUser.uid, vehicle).catch((err) => {
      console.error("Failed to sync vehicle to cloud:", err);
      showToast("⚠️ ซิงก์ขึ้นคลาวด์ไม่สำเร็จ (บันทึกไว้ในเครื่องแล้ว)");
    });
  }
}

function syncVehiclesBatch(vehicles) {
  const now = Date.now();
  vehicles.forEach((v) => {
    v.plateNorm = normalizePlate(v.plate);
    v.updatedAtMs = now;
  });
  saveState();
  if (state.cloudUser && cloudApi && vehicles.length > 0) {
    cloudApi.saveVehiclesBatchToCloud(state.cloudUser.uid, vehicles).catch((err) => {
      console.error("Failed to batch sync to cloud:", err);
      showToast("⚠️ อัปโหลดขึ้นคลาวด์ไม่สำเร็จ (บันทึกไว้ในเครื่องแล้ว)");
    });
  }
}

function syncVehicleDelete(vehicleId) {
  saveState();
  if (state.cloudUser && cloudApi) {
    cloudApi.deleteVehicleFromCloud(state.cloudUser.uid, vehicleId).catch((err) => {
      console.error("Failed to delete from cloud:", err);
      showToast("⚠️ ลบบนคลาวด์ไม่สำเร็จ กรุณาลองใหม่");
    });
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.vehicles)) {
      const needsKindMigration = parsed.vehicles.some(
        (v) => !VEHICLE_KIND_MAP[v.vehicleKind]
      );
      state.vehicles = parsed.vehicles.map(normalizeVehicleRecord);
      if (needsKindMigration) {
        saveState();
      }
    }
  } catch (err) {
    console.error("Failed to load localStorage:", err);
  }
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
  syncVehicleUpsert(v);
  renderAll();
}

function addVehicleAndCheck(plateRaw, type, vehicleKind, note, isoDate) {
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
      syncVehicleUpsert(duplicate);
    }
    showToast(`รถทะเบียน ${duplicate.plate} มีในสมุดแล้ว — ติ๊กมาจอดให้เรียบร้อย`);
    els.plateSearchInput.value = "";
    state.searchQuery = "";
    state.quickNewKindOverride = null;
    renderAll();
    return;
  }

  const resolvedKind = normalizeVehicleKind(vehicleKind, displayPlate);
  const newVehicle = {
    id: makeId(),
    plate: displayPlate,
    plateNorm: norm,
    vehicleKind: resolvedKind,
    type: type === "regular" ? "regular" : "new",
    note: (note || "").trim(),
    firstSeen: isoDate,
    dates: [isoDate],
    updatedAtMs: Date.now(),
  };

  state.vehicles.unshift(newVehicle);
  syncVehicleUpsert(newVehicle);
  els.plateSearchInput.value = "";
  state.searchQuery = "";
  state.quickNewKindOverride = null;
  state.duplicateWarning = null;
  const kindMeta = getVehicleKindMeta(resolvedKind);
  showToast(`เพิ่ม${kindMeta.label} "${displayPlate}" และติ๊กมาวันนี้แล้ว!`);
  renderAll();
  els.plateSearchInput.focus();
}

/** Find existing vehicles matching the typed query for Enter-to-tick. */
function findEnterCandidates(raw) {
  const norm = normalizePlate(raw);
  if (!norm) return [];

  if (/^\d+$/.test(norm)) {
    return state.vehicles.filter((v) => extractPlateMainDigits(v.plate) === norm);
  }

  const exact = state.vehicles.filter((v) => normalizePlate(v.plate) === norm);
  if (exact.length > 0) return exact;

  const inputDigits = extractPlateMainDigits(raw);
  if (inputDigits) {
    return state.vehicles.filter(
      (v) =>
        normalizePlate(v.plate).includes(norm) &&
        extractPlateMainDigits(v.plate) === inputDigits
    );
  }

  const lower = raw.trim().toLowerCase();
  return state.vehicles.filter(
    (v) =>
      normalizePlate(v.plate).includes(norm) ||
      (v.note || "").toLowerCase().includes(lower)
  );
}

function checkInExistingFromQuick(vehicle) {
  if (!isCheckedOn(vehicle, state.activeDate)) {
    vehicle.dates.push(state.activeDate);
    vehicle.dates.sort();
    syncVehicleUpsert(vehicle);
    showToast(`ติ๊กมาจอดแล้ว: ${vehicle.plate}`);
  } else {
    showToast(`✓ ${vehicle.plate} ติ๊กมาแล้ววันนี้`);
  }
  els.plateSearchInput.value = "";
  state.searchQuery = "";
  state.quickNewKindOverride = null;
  state.duplicateWarning = null;
  renderAll();
  els.plateSearchInput.focus();
}

function canQuickEnterAdd(raw, kind) {
  return Boolean(extractPlateMainDigits(raw)) || kind === "no_plate" || kind === "tricycle";
}

function handleQuickEnter() {
  const raw = els.plateSearchInput.value.trim();
  const norm = normalizePlate(raw);
  if (!norm) return;

  const candidates = findEnterCandidates(raw);

  if (candidates.length === 1) {
    checkInExistingFromQuick(candidates[0]);
    return;
  }

  if (candidates.length > 1) {
    state.duplicateWarning = {
      query: cleanPlateDisplay(raw),
      count: candidates.length,
    };
    showToast(`⚠️ พบทะเบียน "${cleanPlateDisplay(raw)}" ซ้ำ ${candidates.length} คัน กรุณากดเลือกคันที่ต้องการ`);
    renderInstantResult();
    return;
  }

  const quickTypeEl = document.getElementById("quickNewType");
  const quickKindEl = document.getElementById("quickNewKind");
  const quickNoteEl = document.getElementById("quickNewNote");

  const type = quickTypeEl ? quickTypeEl.value : "new";
  const kind = quickKindEl ? quickKindEl.value : (state.quickNewKindOverride || detectVehicleKind(raw));
  const note = quickNoteEl ? quickNoteEl.value : "";

  if (!canQuickEnterAdd(raw, kind)) {
    showToast("กรุณากรอกเลขทะเบียนที่มีตัวเลขก่อนกด Enter (หรือกดปุ่ม + เพิ่มด้านล่าง)");
    return;
  }

  addVehicleAndCheck(raw, type, kind, note, state.activeDate);
}

function getFilteredVehicles() {
  const queryNorm = normalizePlate(state.searchQuery);

  return state.vehicles.filter((v) => {
    if (queryNorm) {
      const matchPlate = normalizePlate(v.plate).includes(queryNorm);
      const matchNote = (v.note || "").toLowerCase().includes(state.searchQuery.trim().toLowerCase());
      if (!matchPlate && !matchNote) return false;
    }

    if (state.filterKind !== "all" && v.vehicleKind !== state.filterKind) return false;
    if (state.filterType === "regular" && v.type !== "regular") return false;
    if (state.filterType === "new" && v.type !== "new") return false;
    if (state.filterType === "checked-active" && !isCheckedOn(v, state.activeDate)) return false;

    return true;
  });
}

function formatKindBreakdown(list, extraSuffix = "") {
  const cars = list.filter((v) => v.vehicleKind === "car").length;
  const motos = list.filter((v) => v.vehicleKind === "motorcycle").length;
  const specials = list.length - cars - motos;
  const parts = [`รถยนต์ ${cars}`, `มอไซค์ ${motos}`];
  if (specials > 0) parts.push(`พิเศษ ${specials}`);
  return `${parts.join(" • ")}${extraSuffix}`;
}

function renderStats() {
  const d = state.activeDate;
  els.todayLabel.textContent = formatThaiShortDate(d);

  const checkedToday = state.vehicles.filter((v) => isCheckedOn(v, d));
  const newToday = state.vehicles.filter((v) => v.firstSeen === d && isCheckedOn(v, d));
  const regularCount = state.vehicles.filter((v) => v.type === "regular").length;

  els.statTodayCount.textContent = String(checkedToday.length);
  els.statTodayBreakdown.textContent = formatKindBreakdown(checkedToday);

  els.statNewTodayCount.textContent = String(newToday.length);
  els.statNewBreakdown.textContent = formatKindBreakdown(newToday);

  els.statTotalVehicles.textContent = String(state.vehicles.length);
  els.statTotalBreakdown.textContent = formatKindBreakdown(state.vehicles, ` (ประจำ ${regularCount})`);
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
  const enterCandidates = findEnterCandidates(raw);
  const candidateIds = new Set(enterCandidates.map((v) => v.id));
  const substringMatches = state.vehicles.filter(
    (v) =>
      !candidateIds.has(v.id) &&
      (normalizePlate(v.plate).includes(norm) ||
        (v.note || "").toLowerCase().includes(raw.toLowerCase()))
  );
  const matches = [...enterCandidates, ...substringMatches];

  const exactMatch = state.vehicles.find((v) => normalizePlate(v.plate) === norm);

  const container = document.createElement("div");

  if (state.duplicateWarning && enterCandidates.length > 1) {
    const warnBanner = document.createElement("div");
    warnBanner.className = "duplicate-warning-banner";
    warnBanner.setAttribute("role", "alert");
    warnBanner.textContent = `⚠️ พบทะเบียน "${state.duplicateWarning.query}" ซ้ำกัน ${enterCandidates.length} คัน — กรุณากดเลือกคันที่ต้องการติ๊กด้านล่าง`;
    container.appendChild(warnBanner);
  }

  if (matches.length > 0) {
    const list = document.createElement("div");
    list.className = "instant-match-list";
    const maxShown = state.duplicateWarning ? Math.max(6, enterCandidates.length) : 6;

    matches.slice(0, maxShown).forEach((v) => {
      const checked = isCheckedOn(v, state.activeDate);
      const isCandidate = candidateIds.has(v.id);
      const row = document.createElement("div");
      row.className = `instant-match-item${
        state.duplicateWarning && isCandidate ? " is-duplicate-highlight" : ""
      }`;

      const info = document.createElement("div");
      info.className = "match-info";

      const plateSpan = document.createElement("span");
      plateSpan.className = "plate-pill";
      plateSpan.textContent = v.plate;

      const kindBadge = createKindBadge(v.vehicleKind);

      const typeBadge = document.createElement("span");
      typeBadge.className = `badge ${isNewBadge(v) ? "badge-new" : "badge-regular"}`;
      typeBadge.textContent = isNewBadge(v) ? "คันใหม่ / ขาจร" : "ขาประจำ";

      const countSpan = document.createElement("span");
      countSpan.style.fontSize = "0.85rem";
      countSpan.style.color = "#475569";
      const lastDate = v.dates.length ? formatThaiShortDate(v.dates[v.dates.length - 1]) : "ยังไม่เคยติ๊ก";
      countSpan.textContent = `${v.note ? `${v.note} • ` : ""}เคยมา ${v.dates.length} วัน (ล่าสุด: ${lastDate})`;

      info.append(plateSpan, kindBadge, typeBadge, countSpan);

      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "6px";

      const tickBtn = document.createElement("button");
      tickBtn.type = "button";
      tickBtn.className = checked ? "btn btn-secondary" : "btn btn-success";
      const isSingleEnterTarget = enterCandidates.length === 1 && isCandidate;
      tickBtn.textContent = checked
        ? "✓ ติ๊กแล้ววันนี้ (กดเพื่อยกเลิก)"
        : isSingleEnterTarget
          ? "✓ ติ๊กมาจอดวันนี้ (Enter)"
          : "✓ ติ๊กมาจอดวันนี้";
      tickBtn.addEventListener("click", () => {
        if (state.duplicateWarning && !checked) {
          checkInExistingFromQuick(v);
        } else {
          state.duplicateWarning = null;
          toggleCheckDate(v.id, state.activeDate);
        }
      });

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
    const detectedKind = detectVehicleKind(raw);
    const selectedKind = state.quickNewKindOverride || detectedKind;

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

    const AUTO_KIND_HINTS = {
      motorcycle: "🏍️ ทะเบียน 3 หลัก → มอไซค์อัตโนมัติ",
      red_plate: "🔴 ตรวจพบป้ายแดงอัตโนมัติ",
      tricycle: "🛺 ตรวจพบสามล้ออัตโนมัติ",
      no_plate: "📝 ไม่มีตัวเลข → ไม่มีทะเบียนอัตโนมัติ",
    };
    if (AUTO_KIND_HINTS[detectedKind]) {
      const autoHint = document.createElement("span");
      autoHint.className = "auto-kind-hint";
      autoHint.textContent = AUTO_KIND_HINTS[detectedKind];
      title.appendChild(autoHint);
    }

    const inputs = document.createElement("div");
    inputs.className = "instant-new-inputs";

    const kindSelect = document.createElement("select");
    kindSelect.id = "quickNewKind";
    kindSelect.setAttribute("aria-label", "ชนิดรถ");
    VEHICLE_KINDS.forEach((k) => {
      const opt = document.createElement("option");
      opt.value = k.key;
      opt.textContent = `${k.icon} ${k.label}`;
      kindSelect.appendChild(opt);
    });
    kindSelect.value = selectedKind;
    kindSelect.addEventListener("change", () => {
      state.quickNewKindOverride = kindSelect.value;
    });

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.placeholder = "หมายเหตุ (เช่น ชื่อ/สีรถ/ร้าน)";
    noteInput.id = "quickNewNote";
    noteInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        handleQuickEnter();
      }
    });

    const typeSelect = document.createElement("select");
    typeSelect.id = "quickNewType";
    typeSelect.innerHTML = `
      <option value="new">คันใหม่ / ขาจร</option>
      <option value="regular">ขาประจำ</option>
    `;

    inputs.append(kindSelect, typeSelect, noteInput);
    left.append(title, inputs);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary";
    const willEnterAdd = enterCandidates.length === 0 && canQuickEnterAdd(raw, selectedKind);
    addBtn.textContent = willEnterAdd
      ? `+ เพิ่ม "${cleanPlateDisplay(raw)}" และติ๊กมาวันนี้ (Enter)`
      : `+ เพิ่ม "${cleanPlateDisplay(raw)}" เป็นคันใหม่`;
    addBtn.addEventListener("click", () => {
      addVehicleAndCheck(raw, typeSelect.value, kindSelect.value, noteInput.value, state.activeDate);
    });

    newBox.append(left, addBtn);
    container.appendChild(newBox);
  }

  els.instantResult.innerHTML = "";
  els.instantResult.appendChild(container);
  els.instantResult.hidden = false;
}

function appendGridGroupRow(label, kindClass, daysInMonth) {
  const tr = document.createElement("tr");
  tr.className = `grid-group-row ${kindClass}`;

  const labelTd = document.createElement("td");
  labelTd.className = "sticky-col";
  labelTd.textContent = label;

  const spanTd = document.createElement("td");
  spanTd.colSpan = daysInMonth + 1;

  tr.append(labelTd, spanTd);
  els.gridBody.appendChild(tr);
}

function appendGridVehicleRow(v, daysInMonth, monthPrefix) {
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

  const kindBadge = createKindBadge(v.vehicleKind);

  const badge = document.createElement("span");
  badge.className = `badge ${isNewBadge(v) ? "badge-new" : "badge-regular"}`;
  badge.textContent = isNewBadge(v) ? "ใหม่" : "ประจำ";

  mainLine.append(plateTxt, kindBadge, badge);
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

  // Build Body grouped into Cars & Motorcycles
  els.gridBody.innerHTML = "";

  if (vehicles.length === 0) {
    els.emptyGridState.hidden = false;
    return;
  }
  els.emptyGridState.hidden = true;

  VEHICLE_KINDS.forEach((kindMeta) => {
    const groupList = vehicles.filter((v) => v.vehicleKind === kindMeta.key);
    if (groupList.length === 0) return;
    appendGridGroupRow(
      `${kindMeta.icon} ${kindMeta.groupLabel} (${groupList.length} คัน)`,
      kindMeta.groupClass,
      daysInMonth
    );
    groupList.forEach((v) => appendGridVehicleRow(v, daysInMonth, monthPrefix));
  });
}

function renderTodayCardsSection(titleText, kindClass, list) {
  if (list.length === 0) return;

  const section = document.createElement("section");
  const heading = document.createElement("h3");
  heading.className = `today-group-header ${kindClass}`;
  heading.textContent = `${titleText} (${list.length} คัน)`;

  const grid = document.createElement("div");
  grid.className = "today-cards";

  // Sort checked items first, then alphabetically
  const sorted = [...list].sort((a, b) => {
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

    const kindBadge = createKindBadge(v.vehicleKind);

    const typeBadge = document.createElement("span");
    typeBadge.className = `badge ${isNewBadge(v) ? "badge-new" : "badge-regular"}`;
    typeBadge.textContent = isNewBadge(v) ? "คันใหม่" : "ขาประจำ";

    title.append(plateBtn, kindBadge, typeBadge);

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
    grid.appendChild(card);
  });

  section.append(heading, grid);
  els.todayCardsList.appendChild(section);
}

function renderTodayCards() {
  const vehicles = getFilteredVehicles();
  els.todayCardsList.innerHTML = "";

  if (vehicles.length === 0) {
    els.emptyTodayState.hidden = false;
    return;
  }
  els.emptyTodayState.hidden = true;

  VEHICLE_KINDS.forEach((kindMeta) => {
    const groupList = vehicles.filter((v) => v.vehicleKind === kindMeta.key);
    renderTodayCardsSection(
      `${kindMeta.icon} ${kindMeta.groupLabel}`,
      kindMeta.groupClass,
      groupList
    );
  });
}

function openVehicleModal(vehicleId) {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v) return;

  state.editingVehicleId = v.id;
  els.modalPlateTitle.textContent = v.plate;
  els.editPlateInput.value = v.plate;
  els.editKindInput.value = v.vehicleKind;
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
      vehicleKind: "car",
      type: "regular",
      note: "เก๋งขาว คุณสมชาย (รายเดือน)",
      firstSeen: d3,
      dates: [d3, d2, d1, d0],
    },
    {
      plate: "บษ 8899 นนทบุรี",
      vehicleKind: "car",
      type: "regular",
      note: "กระบะดำ ร้านกาแฟ",
      firstSeen: d3,
      dates: [d3, d1, d0],
    },
    {
      plate: "1กก 4567 กทม",
      vehicleKind: "car",
      type: "regular",
      note: "SUV เทา พี่แอน",
      firstSeen: d2,
      dates: [d2, d1],
    },
    {
      plate: "7กท 9090 กทม",
      vehicleKind: "car",
      type: "new",
      note: "รถส่งของ (มาครั้งแรก)",
      firstSeen: d0,
      dates: [d0],
    },
    {
      plate: "1กข 234 กทม",
      vehicleKind: "motorcycle",
      type: "regular",
      note: "เวฟแดง พี่บอย",
      firstSeen: d3,
      dates: [d3, d2, d0],
    },
    {
      plate: "ขง 567 นนทบุรี",
      vehicleKind: "motorcycle",
      type: "new",
      note: "ไรเดอร์ส่งอาหาร",
      firstSeen: d0,
      dates: [d0],
    },
    {
      plate: "ก-4567 กทม",
      vehicleKind: "red_plate",
      type: "new",
      note: "รถใหม่ป้ายแดง คุณนิด",
      firstSeen: d0,
      dates: [d0],
    },
    {
      plate: "สามล้อป้าแดง",
      vehicleKind: "tricycle",
      type: "regular",
      note: "พ่วงข้างขายผลไม้",
      firstSeen: d3,
      dates: [d3, d1, d0],
    },
    {
      plate: "เวฟดำไม่มีป้าย",
      vehicleKind: "no_plate",
      type: "new",
      note: "จอดฝั่งข้างร้าน",
      firstSeen: d0,
      dates: [d0],
    },
  ];

  const newlyAdded = [];
  samples.forEach((s) => {
    const exists = state.vehicles.some(
      (v) => normalizePlate(v.plate) === normalizePlate(s.plate)
    );
    if (!exists) {
      const rec = normalizeVehicleRecord({
        id: makeId(),
        ...s,
        dates: [...new Set(s.dates)].sort(),
      });
      state.vehicles.push(rec);
      newlyAdded.push(rec);
    }
  });

  if (newlyAdded.length > 0) {
    syncVehiclesBatch(newlyAdded);
  }
  renderAll();
  showToast(
    newlyAdded.length > 0
      ? `เพิ่มรถตัวอย่าง ${newlyAdded.length} คันเรียบร้อย`
      : "มีรถตัวอย่างอยู่ในสมุดครบแล้วครับ"
  );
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

  const headers = ["ทะเบียนรถ", "ชนิดรถ", "ประเภท", "หมายเหตุ"];
  for (let day = 1; day <= daysInMonth; day++) {
    headers.push(`${day}/${month + 1}/${year + 543}`);
  }
  headers.push("รวมทั้งเดือน");

  const rows = [headers];

  state.vehicles.forEach((v) => {
    const row = [
      v.plate,
      getVehicleKindMeta(v.vehicleKind).label,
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
      syncVehiclesBatch(state.vehicles);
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
    state.duplicateWarning = null;
    if (!state.searchQuery.trim()) {
      state.quickNewKindOverride = null;
    }
    renderAll();
  });

  els.plateSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      handleQuickEnter();
    }
  });

  els.btnClearSearch.addEventListener("click", () => {
    els.plateSearchInput.value = "";
    state.searchQuery = "";
    state.quickNewKindOverride = null;
    state.duplicateWarning = null;
    els.plateSearchInput.focus();
    renderAll();
  });

  els.kindFilterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filterKind = btn.dataset.kind || "all";
      els.kindFilterBtns.forEach((b) => b.classList.toggle("active", b === btn));
      renderAll();
    });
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
    v.vehicleKind = normalizeVehicleKind(els.editKindInput.value, nextPlate);
    v.type = els.editTypeInput.value === "regular" ? "regular" : "new";
    v.note = els.editNoteInput.value.trim();
    syncVehicleUpsert(v);
    closeModal();
    renderAll();
    showToast(`บันทึกข้อมูล ${v.plate} แล้ว`);
  });

  els.btnDeleteVehicle.addEventListener("click", () => {
    const v = state.vehicles.find((item) => item.id === state.editingVehicleId);
    if (!v) return;
    state.vehicles = state.vehicles.filter((item) => item.id !== v.id);
    syncVehicleDelete(v.id);
    closeModal();
    renderAll();
    showToast(`ลบรถ ${v.plate} ออกจากสมุดแล้ว`);
  });

  bindCloudEvents();
}

function formatFirebaseAuthError(err) {
  const code = err?.code || "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
    case "auth/email-already-in-use":
      return "อีเมลนี้ถูกสมัครไว้แล้ว กรุณาเปลี่ยนไปใช้แท็บ 'เข้าสู่ระบบ'";
    case "auth/weak-password":
      return "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร";
    case "auth/invalid-email":
      return "รูปแบบอีเมลไม่ถูกต้อง";
    case "auth/popup-closed-by-user":
      return "ปิดหน้าต่างล็อกอินก่อนทำรายการเสร็จ";
    case "auth/popup-blocked":
      return "เบราว์เซอร์บล็อกป๊อปอัป กรุณาอนุญาตป๊อปอัปหรือใช้อีเมล+รหัสผ่าน";
    case "auth/unauthorized-domain":
      return `โดเมน "${location.hostname}" ยังไม่ได้เพิ่มใน Authorized Domains ของ Firebase`;
    case "auth/network-request-failed":
      return "เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาลองใหม่อีกครั้ง";
    default:
      return err?.message || "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
  }
}

function renderCloudStatus() {
  if (!state.cloudReady) {
    els.btnCloudAuth.hidden = false;
    els.cloudUserPill.hidden = true;
    els.localMergeBanner.hidden = true;
    return;
  }

  if (state.cloudUser) {
    els.btnCloudAuth.hidden = true;
    els.cloudUserPill.hidden = false;
    const displayLabel = state.cloudUser.email || state.cloudUser.displayName || "บัญชีคลาวด์";
    els.cloudUserLabel.textContent = state.cloudSyncing
      ? `กำลังซิงก์... (${displayLabel})`
      : state.cloudFromCache
        ? `ออฟไลน์ (${displayLabel})`
        : `ซิงก์แล้ว (${displayLabel})`;
    els.cloudStatusDot.className = `cloud-dot${
      state.cloudSyncing ? " is-syncing" : state.cloudFromCache ? " is-offline" : ""
    }`;
  } else {
    els.btnCloudAuth.hidden = false;
    els.cloudUserPill.hidden = true;
    els.localMergeBanner.hidden = true;
  }

  if (state.cloudUser && state.pendingLocalMerge.length > 0) {
    els.localMergeText.textContent = `พบรถในเครื่องนี้ ${state.pendingLocalMerge.length} คันที่ยังไม่อยู่บนคลาวด์ ต้องการอัปโหลดรวมด้วยไหม?`;
    els.localMergeBanner.hidden = false;
  } else {
    els.localMergeBanner.hidden = true;
  }
}

function setAuthModalMode(mode) {
  state.authMode = mode;
  els.authModeLogin.classList.toggle("active", mode === "login");
  els.authModeRegister.classList.toggle("active", mode === "register");
  els.btnEmailAuthSubmit.textContent =
    mode === "login" ? "เข้าสู่ระบบด้วยอีเมล" : "สมัครบัญชีใหม่และซิงก์";
  els.authErrorMsg.hidden = true;
}

function showAuthError(msg) {
  els.authErrorMsg.textContent = msg;
  els.authErrorMsg.hidden = false;
}

function bindCloudEvents() {
  els.btnCloudAuth.addEventListener("click", () => {
    if (!state.cloudReady) {
      showToast("ระบบซิงก์คลาวด์ใช้งานได้เมื่อเปิดผ่านเว็บ (http/https)");
      return;
    }
    els.authErrorMsg.hidden = true;
    setAuthModalMode("login");
    els.authModal.showModal();
  });

  els.btnCloseAuthModal.addEventListener("click", () => els.authModal.close());
  els.authModeLogin.addEventListener("click", () => setAuthModalMode("login"));
  els.authModeRegister.addEventListener("click", () => setAuthModalMode("register"));

  els.btnGoogleSignIn.addEventListener("click", async () => {
    if (!cloudApi) return;
    els.authErrorMsg.hidden = true;
    els.btnGoogleSignIn.disabled = true;
    try {
      await cloudApi.signInWithGoogle();
      els.authModal.close();
      showToast("เข้าสู่ระบบด้วย Google สำเร็จ!");
    } catch (err) {
      showAuthError(formatFirebaseAuthError(err));
    } finally {
      els.btnGoogleSignIn.disabled = false;
    }
  });

  els.emailAuthForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!cloudApi) return;
    const email = els.authEmailInput.value.trim();
    const password = els.authPasswordInput.value;
    els.authErrorMsg.hidden = true;
    els.btnEmailAuthSubmit.disabled = true;
    try {
      if (state.authMode === "register") {
        await cloudApi.registerWithEmail(email, password);
        showToast("สมัครบัญชีและเชื่อมต่อคลาวด์สำเร็จ!");
      } else {
        await cloudApi.signInWithEmail(email, password);
        showToast("เข้าสู่ระบบสำเร็จ!");
      }
      els.authModal.close();
      els.authPasswordInput.value = "";
    } catch (err) {
      showAuthError(formatFirebaseAuthError(err));
    } finally {
      els.btnEmailAuthSubmit.disabled = false;
    }
  });

  els.btnCloudSignOut.addEventListener("click", async () => {
    if (!cloudApi) return;
    try {
      await cloudApi.signOutCloud();
      localStorage.removeItem(LAST_CLOUD_UID_KEY);
      showToast("ออกจากระบบคลาวด์แล้ว (ข้อมูลในเครื่องยังอยู่)");
    } catch (err) {
      console.error("Sign out error:", err);
      showToast("ออกจากระบบไม่สำเร็จ");
    }
  });

  els.btnMergeLocalToCloud.addEventListener("click", async () => {
    if (!cloudApi || !state.cloudUser || state.pendingLocalMerge.length === 0) return;
    const toUpload = [...state.pendingLocalMerge];
    state.pendingLocalMerge = [];
    renderCloudStatus();
    try {
      await cloudApi.saveVehiclesBatchToCloud(state.cloudUser.uid, toUpload);
      showToast(`☁️ นำเข้ารถ ${toUpload.length} คันขึ้นคลาวด์สำเร็จ!`);
    } catch (err) {
      console.error("Merge upload error:", err);
      showToast("⚠️ นำเข้าขึ้นคลาวด์ไม่สำเร็จ กรุณาลองใหม่");
    }
  });

  els.btnDismissMerge.addEventListener("click", () => {
    state.pendingLocalMerge = [];
    renderCloudStatus();
  });
}

async function initCloudIntegration() {
  if (location.protocol !== "http:" && location.protocol !== "https:") {
    renderCloudStatus();
    return;
  }

  try {
    cloudApi = await import("./firebase-sync.js");
    state.cloudReady = true;
    renderCloudStatus();

    cloudApi.initCloudSync({
      onAuthChange: (user) => {
        state.cloudUser = user;
        state.handledInitialSnapshot = false;
        state.pendingLocalMerge = [];
        if (user) {
          state.cloudSyncing = true;
          state.preAuthLocalVehicles = [...state.vehicles];
        } else {
          state.cloudSyncing = false;
          state.cloudFromCache = false;
          state.preAuthLocalVehicles = [];
        }
        renderCloudStatus();
      },
      onVehiclesSnapshot: (docs, meta) => {
        state.cloudSyncing = meta.hasPendingWrites;
        state.cloudFromCache = meta.fromCache;

        const normalized = docs
          .map(normalizeVehicleRecord)
          .sort((a, b) => {
            if (b.updatedAtMs !== a.updatedAtMs) return b.updatedAtMs - a.updatedAtMs;
            return b.firstSeen.localeCompare(a.firstSeen) || a.plate.localeCompare(b.plate, "th");
          });

        if (!meta.fromCache && !state.handledInitialSnapshot && state.cloudUser) {
          state.handledInitialSnapshot = true;
          const lastUid = localStorage.getItem(LAST_CLOUD_UID_KEY);
          localStorage.setItem(LAST_CLOUD_UID_KEY, state.cloudUser.uid);

          if (normalized.length === 0 && state.preAuthLocalVehicles.length > 0) {
            const toMigrate = [...state.preAuthLocalVehicles];
            cloudApi
              .saveVehiclesBatchToCloud(state.cloudUser.uid, toMigrate)
              .then(() => {
                showToast(`☁️ อัปโหลดข้อมูลเดิม ${toMigrate.length} คันขึ้นคลาวด์แล้ว!`);
              })
              .catch((err) => {
                console.error("Auto-migration error:", err);
                showToast("⚠️ อัปโหลดข้อมูลเดิมขึ้นคลาวด์ไม่สำเร็จ");
              });
            renderCloudStatus();
            return;
          }

          if (normalized.length > 0 && lastUid !== state.cloudUser.uid && state.preAuthLocalVehicles.length > 0) {
            const cloudNorms = new Set(normalized.map((v) => normalizePlate(v.plate)));
            const localOnly = state.preAuthLocalVehicles.filter(
              (lv) => !cloudNorms.has(normalizePlate(lv.plate))
            );
            if (localOnly.length > 0) {
              state.pendingLocalMerge = localOnly;
            }
          }
        }

        // Avoid flickering empty during initial cache-only read right before server responds
        if (
          normalized.length === 0 &&
          meta.fromCache &&
          !state.handledInitialSnapshot &&
          state.preAuthLocalVehicles.length > 0
        ) {
          renderCloudStatus();
          return;
        }

        state.vehicles = normalized;
        saveState();
        renderAll();
        renderCloudStatus();
      },
      onSyncError: () => {
        state.cloudSyncing = false;
        renderCloudStatus();
        showToast("⚠️ เชื่อมต่อฐานข้อมูลไม่สำเร็จ กรุณาตรวจสอบเน็ตหรือสิทธิ์เข้าถึง");
      },
    });
  } catch (err) {
    console.warn("Cloud sync unavailable:", err);
    state.cloudReady = false;
    renderCloudStatus();
  }
}

loadState();
bindEvents();
renderAll();
initCloudIntegration();
