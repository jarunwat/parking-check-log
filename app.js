const STORAGE_KEY = "parking_check_log_v1";
const LAST_CLOUD_UID_KEY = "parking_check_log_cloud_uid";
const INPUT_MODE_KEY = "parking_check_log_input_mode";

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

/** Always read current local calendar date so tabs kept open past midnight stay accurate. */
function getTodayISO() {
  return toISODate(new Date());
}

/** Generate a safe unique ID even on file:// origins where crypto.randomUUID may be unavailable. */
function makeId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `v_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/** Normalize a license plate string for reliable matching (ignores spaces, hyphens, dots, and case). */
function normalizePlate(plate) {
  return String(plate || "")
    .trim()
    .replace(/[\s\-·.]+/g, "")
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

const INITIAL_TODAY_ISO = getTodayISO();

function getDefaultShift() {
  return new Date().getHours() < 13 ? "morning" : "evening";
}

const SHIFT_META = {
  morning: { key: "morning", label: "เช้า", icon: "☀️", short: "ช" },
  evening: { key: "evening", label: "เย็น", icon: "🌙", short: "ย" },
};

function getShiftMeta(shift) {
  return shift === "evening" ? SHIFT_META.evening : SHIFT_META.morning;
}

const BILLING_PACKAGES = [
  { key: "monthly", label: "รายเดือน", shortLabel: "เดือน", badgeClass: "badge-pkg-monthly" },
  { key: "weekly", label: "รายสัปดาห์", shortLabel: "สัปดาห์", badgeClass: "badge-pkg-weekly" },
  { key: "daily", label: "รายวัน", shortLabel: "วัน", badgeClass: "badge-pkg-daily" },
];
const BILLING_PACKAGE_MAP = Object.fromEntries(BILLING_PACKAGES.map((p) => [p.key, p]));

const DEFAULT_BILLING_SETTINGS = {
  monthlyCutoffDay: 1,
  rates: {
    car: { daily: 50, weekly: 300, monthly: 1000 },
    motorcycle: { daily: 20, weekly: 100, monthly: 350 },
    red_plate: { daily: 50, weekly: 300, monthly: 1000 },
    tricycle: { daily: 30, weekly: 150, monthly: 500 },
    no_plate: { daily: 20, weekly: 100, monthly: 350 },
  },
  updatedAtMs: 0,
};

function cloneDefaultBillingSettings() {
  return JSON.parse(JSON.stringify(DEFAULT_BILLING_SETTINGS));
}

function formatBaht(amount) {
  const num = Number(amount || 0);
  return `฿${num.toLocaleString("th-TH")}`;
}

function isValidIsoDate(val) {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function parseISODate(iso) {
  return iso.split("-").map(Number);
}

function makeISODate(y, m1, d) {
  return `${y}-${String(m1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function daysInMonth(year, month0) {
  return new Date(year, month0 + 1, 0).getDate();
}

function addDaysISO(iso, deltaDays) {
  const [y, m1, d] = parseISODate(iso);
  const dt = new Date(Date.UTC(y, m1 - 1, d + deltaDays));
  return makeISODate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function daysBetweenISO(startIso, endIso) {
  const [sy, sm1, sd] = parseISODate(startIso);
  const [ey, em1, ed] = parseISODate(endIso);
  const sUtc = Date.UTC(sy, sm1 - 1, sd);
  const eUtc = Date.UTC(ey, em1 - 1, ed);
  return Math.round((eUtc - sUtc) / 86400000);
}

function normalizeBillingSettings(raw) {
  const base = cloneDefaultBillingSettings();
  if (!raw || typeof raw !== "object") return base;
  const cutoff = Number.parseInt(raw.monthlyCutoffDay, 10);
  base.monthlyCutoffDay = Number.isInteger(cutoff) && cutoff >= 1 && cutoff <= 31 ? cutoff : 1;
  VEHICLE_KINDS.forEach((k) => {
    const src = raw.rates?.[k.key] || {};
    BILLING_PACKAGES.forEach((p) => {
      const n = Number(src[p.key]);
      if (Number.isFinite(n) && n >= 0) {
        base.rates[k.key][p.key] = Math.min(Math.round(n), 1000000);
      }
    });
  });
  base.updatedAtMs =
    raw.updatedAt && typeof raw.updatedAt.toMillis === "function"
      ? raw.updatedAt.toMillis()
      : typeof raw.updatedAtMs === "number"
        ? raw.updatedAtMs
        : 0;
  return base;
}

const state = {
  vehicles: [],
  billingSettings: cloneDefaultBillingSettings(),
  activeDate: INITIAL_TODAY_ISO,
  activeShift: getDefaultShift(),
  billingRefDate: INITIAL_TODAY_ISO,
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(), // 0-11
  activeTab: "grid",
  filterType: "all",
  filterKind: "all",
  filterPackage: "all",
  filterPaymentStatus: "all",
  searchQuery: "",
  inputMode: localStorage.getItem(INPUT_MODE_KEY) === "numeric" ? "numeric" : "text",
  quickNewKindOverride: null,
  quickNewPackageOverride: null,
  duplicateWarning: null,
  recentCheckedVehicleId: null,
  pendingGridAutoScroll: true,
  editingVehicleId: null,
  cloudUser: null,
  cloudReady: false,
  cloudSyncing: false,
  cloudFromCache: false,
  handledInitialSnapshot: false,
  handledSettingsSnapshot: false,
  preAuthLocalVehicles: [],
  pendingLocalMerge: [],
  authMode: "login",
};

let cloudApi = null;

// DOM References
const els = {
  btnToggleTopbarTools: document.getElementById("btnToggleTopbarTools"),
  topbarTools: document.getElementById("topbarTools"),
  btnCloudAuth: document.getElementById("btnCloudAuth"),
  cloudUserPill: document.getElementById("cloudUserPill"),
  cloudStatusDot: document.getElementById("cloudStatusDot"),
  cloudUserLabel: document.getElementById("cloudUserLabel"),
  btnCloudSignOut: document.getElementById("btnCloudSignOut"),
  localMergeBanner: document.getElementById("localMergeBanner"),
  localMergeText: document.getElementById("localMergeText"),
  btnMergeLocalToCloud: document.getElementById("btnMergeLocalToCloud"),
  btnDismissMerge: document.getElementById("btnDismissMerge"),
  demoBanner: document.getElementById("demoBanner"),
  demoBannerText: document.getElementById("demoBannerText"),
  btnClearDemoBanner: document.getElementById("btnClearDemoBanner"),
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
  statBillingCard: document.getElementById("statBillingCard"),
  statBillingPeriodLabel: document.getElementById("statBillingPeriodLabel"),
  statRevenueCollected: document.getElementById("statRevenueCollected"),
  statRevenueBreakdown: document.getElementById("statRevenueBreakdown"),
  activeDateInput: document.getElementById("activeDateInput"),
  btnJumpToday: document.getElementById("btnJumpToday"),
  btnShiftMorning: document.getElementById("btnShiftMorning"),
  btnShiftEvening: document.getElementById("btnShiftEvening"),
  btnModeFull: document.getElementById("btnModeFull"),
  btnModeNumeric: document.getElementById("btnModeNumeric"),
  plateSearchInput: document.getElementById("plateSearchInput"),
  btnClearSearch: document.getElementById("btnClearSearch"),
  btnQuickSubmit: document.getElementById("btnQuickSubmit"),
  instantResult: document.getElementById("instantResult"),
  recentCheckinBar: document.getElementById("recentCheckinBar"),
  tabGrid: document.getElementById("tabGrid"),
  tabToday: document.getElementById("tabToday"),
  tabBilling: document.getElementById("tabBilling"),
  viewGrid: document.getElementById("viewGrid"),
  viewToday: document.getElementById("viewToday"),
  viewBilling: document.getElementById("viewBilling"),
  kindFilterBtns: Array.from(document.querySelectorAll(".kind-filter-btn")),
  packageFilter: document.getElementById("packageFilter"),
  typeFilter: document.getElementById("typeFilter"),
  monthNav: document.getElementById("monthNav"),
  btnPrevMonth: document.getElementById("btnPrevMonth"),
  btnNextMonth: document.getElementById("btnNextMonth"),
  monthLabel: document.getElementById("monthLabel"),
  gridTableScroll: document.querySelector("#viewGrid .table-scroll"),
  gridHead: document.getElementById("gridHead"),
  gridBody: document.getElementById("gridBody"),
  emptyGridState: document.getElementById("emptyGridState"),
  btnEmptyLoadDemo: document.getElementById("btnEmptyLoadDemo"),
  todayCardsList: document.getElementById("todayCardsList"),
  emptyTodayState: document.getElementById("emptyTodayState"),
  btnPrevCycle: document.getElementById("btnPrevCycle"),
  btnNextCycle: document.getElementById("btnNextCycle"),
  btnCurrentCycle: document.getElementById("btnCurrentCycle"),
  billingCycleLabel: document.getElementById("billingCycleLabel"),
  billingCutoffBadge: document.getElementById("billingCutoffBadge"),
  paymentStatusFilter: document.getElementById("paymentStatusFilter"),
  btnOpenSettingsInline: document.getElementById("btnOpenSettingsInline"),
  btnExportBillingCsv: document.getElementById("btnExportBillingCsv"),
  billingTotalAmount: document.getElementById("billingTotalAmount"),
  billingTotalSub: document.getElementById("billingTotalSub"),
  billingPaidAmount: document.getElementById("billingPaidAmount"),
  billingPaidSub: document.getElementById("billingPaidSub"),
  billingUnpaidAmount: document.getElementById("billingUnpaidAmount"),
  billingUnpaidSub: document.getElementById("billingUnpaidSub"),
  billingPackageBreakdown: document.getElementById("billingPackageBreakdown"),
  billingCutoffHint: document.getElementById("billingCutoffHint"),
  billingBody: document.getElementById("billingBody"),
  emptyBillingState: document.getElementById("emptyBillingState"),
  btnBillingSettings: document.getElementById("btnBillingSettings"),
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
  editPackageInput: document.getElementById("editPackageInput"),
  editCustomPriceInput: document.getElementById("editCustomPriceInput"),
  editPackageStartInput: document.getElementById("editPackageStartInput"),
  editCutoffOverrideWrap: document.getElementById("editCutoffOverrideWrap"),
  editCutoffOverrideInput: document.getElementById("editCutoffOverrideInput"),
  modalBillingSummary: document.getElementById("modalBillingSummary"),
  editNoteInput: document.getElementById("editNoteInput"),
  modalHistoryCount: document.getElementById("modalHistoryCount"),
  modalHistoryList: document.getElementById("modalHistoryList"),
  modalPaymentCount: document.getElementById("modalPaymentCount"),
  modalPaymentList: document.getElementById("modalPaymentList"),
  btnDeleteVehicle: document.getElementById("btnDeleteVehicle"),
  btnCloseModal: document.getElementById("btnCloseModal"),
  btnCancelModal: document.getElementById("btnCancelModal"),
  settingsModal: document.getElementById("settingsModal"),
  settingsModalForm: document.getElementById("settingsModalForm"),
  btnCloseSettingsModal: document.getElementById("btnCloseSettingsModal"),
  btnCancelSettingsModal: document.getElementById("btnCancelSettingsModal"),
  settingCutoffDaySelect: document.getElementById("settingCutoffDaySelect"),
  cutoffPresetBtns: Array.from(document.querySelectorAll(".cutoff-preset-btn")),
  settingCutoffPreview: document.getElementById("settingCutoffPreview"),
  btnResetDefaultRates: document.getElementById("btnResetDefaultRates"),
  settingsRatesBody: document.getElementById("settingsRatesBody"),
  paymentModal: document.getElementById("paymentModal"),
  paymentModalForm: document.getElementById("paymentModalForm"),
  payModalPlate: document.getElementById("payModalPlate"),
  payModalMeta: document.getElementById("payModalMeta"),
  payAmountInput: document.getElementById("payAmountInput"),
  payNoteInput: document.getElementById("payNoteInput"),
  payMethodChips: Array.from(document.querySelectorAll(".pay-method-chip")),
  btnClosePayModal: document.getElementById("btnClosePayModal"),
  btnCancelPayModal: document.getElementById("btnCancelPayModal"),
  confirmModal: document.getElementById("confirmModal"),
  confirmModalTitle: document.getElementById("confirmModalTitle"),
  confirmModalMessage: document.getElementById("confirmModalMessage"),
  btnCloseConfirmModal: document.getElementById("btnCloseConfirmModal"),
  btnCancelConfirmModal: document.getElementById("btnCancelConfirmModal"),
  btnOkConfirmModal: document.getElementById("btnOkConfirmModal"),
  importModeModal: document.getElementById("importModeModal"),
  importModeMessage: document.getElementById("importModeMessage"),
  btnCloseImportModeModal: document.getElementById("btnCloseImportModeModal"),
  btnCancelImportMode: document.getElementById("btnCancelImportMode"),
  btnImportMerge: document.getElementById("btnImportMerge"),
  btnImportReplace: document.getElementById("btnImportReplace"),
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

/** Normalize a payment entry inside vehicle.payments. */
function normalizePaymentEntry(p) {
  if (!p || typeof p !== "object") return null;
  const periodKey = String(p.periodKey || "").trim().slice(0, 60);
  if (!periodKey) return null;
  const packageType = BILLING_PACKAGE_MAP[p.packageType] ? p.packageType : "daily";
  const amount = Number(p.amount);
  const today = getTodayISO();
  return {
    periodKey,
    packageType,
    periodStart: isValidIsoDate(p.periodStart) ? p.periodStart : today,
    periodEnd: isValidIsoDate(p.periodEnd) ? p.periodEnd : today,
    amount: Number.isFinite(amount) && amount >= 0 ? Math.min(Math.round(amount), 1000000) : 0,
    paidAt: isValidIsoDate(p.paidAt) ? p.paidAt : today,
    note: String(p.note || "").trim().slice(0, 120),
  };
}

/** Normalize an incoming stored/restored vehicle record. */
function normalizeVehicleRecord(v) {
  const plate = cleanPlateDisplay(v.plate);
  const today = getTodayISO();
  const updatedAtMs =
    v.updatedAt && typeof v.updatedAt.toMillis === "function"
      ? v.updatedAt.toMillis()
      : typeof v.updatedAtMs === "number"
        ? v.updatedAtMs
        : 0;
  const type = v.type === "regular" ? "regular" : "new";
  const firstSeen = isValidIsoDate(v.firstSeen) ? v.firstSeen : today;
  const billingPackage = BILLING_PACKAGE_MAP[v.billingPackage]
    ? v.billingPackage
    : type === "regular"
      ? "monthly"
      : "daily";
  const customPriceRaw = v.customPrice;
  const customPriceNum =
    customPriceRaw !== null && customPriceRaw !== undefined && customPriceRaw !== ""
      ? Number(customPriceRaw)
      : null;
  const customPrice =
    customPriceNum !== null && Number.isFinite(customPriceNum) && customPriceNum >= 0
      ? Math.min(Math.round(customPriceNum), 1000000)
      : null;
  const cutoffRaw = Number.parseInt(v.monthlyCutoffOverride, 10);
  const monthlyCutoffOverride =
    Number.isInteger(cutoffRaw) && cutoffRaw >= 1 && cutoffRaw <= 31 ? cutoffRaw : null;
  const packageStartDate = isValidIsoDate(v.packageStartDate) ? v.packageStartDate : firstSeen;
  const paymentsMap = new Map();
  if (Array.isArray(v.payments)) {
    v.payments.forEach((rawPay) => {
      const normalizedPay = normalizePaymentEntry(rawPay);
      if (normalizedPay) paymentsMap.set(normalizedPay.periodKey, normalizedPay);
    });
  }
  const payments = Array.from(paymentsMap.values()).sort((a, b) =>
    a.periodStart.localeCompare(b.periodStart)
  );

  const morningDates = Array.isArray(v.morningDates)
    ? [...new Set(v.morningDates.filter(isValidIsoDate))].sort()
    : [];
  const eveningDates = Array.isArray(v.eveningDates)
    ? [...new Set(v.eveningDates.filter(isValidIsoDate))].sort()
    : [];
  const rawDates = Array.isArray(v.dates) ? v.dates.filter(isValidIsoDate) : [];
  const dates = [...new Set([...rawDates, ...morningDates, ...eveningDates])].sort();

  return {
    id: v.id || makeId(),
    plate,
    plateNorm: normalizePlate(plate),
    vehicleKind: normalizeVehicleKind(v.vehicleKind, plate),
    type,
    note: v.note || "",
    firstSeen,
    dates,
    morningDates,
    eveningDates,
    billingPackage,
    customPrice,
    monthlyCutoffOverride,
    packageStartDate,
    payments,
    updatedAtMs,
  };
}

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      vehicles: state.vehicles,
      billingSettings: state.billingSettings,
    })
  );
}

function syncBillingSettings(settings) {
  state.billingSettings = normalizeBillingSettings(settings);
  state.billingSettings.updatedAtMs = Date.now();
  saveState();
  if (state.cloudUser && cloudApi) {
    cloudApi
      .saveBillingSettingsToCloud(state.cloudUser.uid, state.billingSettings)
      .catch((err) => {
        console.error("Failed to sync billing settings to cloud:", err);
        showToast("⚠️ ซิงก์การตั้งค่าราคาขึ้นคลาวด์ไม่สำเร็จ (บันทึกไว้ในเครื่องแล้ว)");
      });
  }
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
    if (parsed.billingSettings) {
      state.billingSettings = normalizeBillingSettings(parsed.billingSettings);
    }
    if (Array.isArray(parsed.vehicles)) {
      const needsMigration = parsed.vehicles.some(
        (v) => !VEHICLE_KIND_MAP[v.vehicleKind] || !BILLING_PACKAGE_MAP[v.billingPackage]
      );
      state.vehicles = parsed.vehicles.map(normalizeVehicleRecord);
      if (needsMigration) {
        saveState();
      }
    }
  } catch (err) {
    console.error("Failed to load localStorage:", err);
  }
}

function getPackageMeta(pkg) {
  return BILLING_PACKAGE_MAP[pkg] || BILLING_PACKAGE_MAP.daily;
}

function createPackageBadge(pkg) {
  const meta = getPackageMeta(pkg);
  const span = document.createElement("span");
  span.className = `badge ${meta.badgeClass}`;
  span.textContent = meta.label;
  return span;
}

function getDefaultRate(vehicleKind, pkg) {
  const kindRates = state.billingSettings.rates[vehicleKind] || state.billingSettings.rates.car;
  return kindRates[pkg] ?? 0;
}

function getEffectiveUnitRate(vehicle, pkgOverride) {
  const pkg = pkgOverride || vehicle.billingPackage || "daily";
  if (
    !pkgOverride &&
    vehicle.customPrice !== null &&
    vehicle.customPrice !== undefined
  ) {
    return vehicle.customPrice;
  }
  return getDefaultRate(vehicle.vehicleKind, pkg);
}

function getEffectiveMonthlyCutoff(vehicle) {
  return vehicle.monthlyCutoffOverride || state.billingSettings.monthlyCutoffDay || 1;
}

function getMonthlyCycleForDate(refIso, cutoffDay) {
  const safeCutoff = Math.max(1, Math.min(31, Number.parseInt(cutoffDay, 10) || 1));
  const [y, m1, d] = parseISODate(refIso);
  const m0 = m1 - 1;
  const clampedThis = Math.min(safeCutoff, daysInMonth(y, m0));

  let startY;
  let startM0;
  let startD;
  let nextY;
  let nextM0;
  let nextD;

  if (d >= clampedThis) {
    startY = y;
    startM0 = m0;
    startD = clampedThis;
    nextM0 = m0 + 1;
    nextY = nextM0 > 11 ? y + 1 : y;
    nextM0 = nextM0 > 11 ? 0 : nextM0;
    nextD = Math.min(safeCutoff, daysInMonth(nextY, nextM0));
  } else {
    let prevM0 = m0 - 1;
    const prevY = prevM0 < 0 ? y - 1 : y;
    prevM0 = prevM0 < 0 ? 11 : prevM0;
    startY = prevY;
    startM0 = prevM0;
    startD = Math.min(safeCutoff, daysInMonth(prevY, prevM0));
    nextY = y;
    nextM0 = m0;
    nextD = clampedThis;
  }

  const periodStart = makeISODate(startY, startM0 + 1, startD);
  const nextStart = makeISODate(nextY, nextM0 + 1, nextD);
  const periodEnd = addDaysISO(nextStart, -1);
  return {
    periodStart,
    periodEnd,
    periodKey: `monthly:${periodStart}`,
  };
}

function getWeeklyCycleForDate(refIso, anchorIso) {
  const anchor = isValidIsoDate(anchorIso) ? anchorIso : refIso;
  const diff = daysBetweenISO(anchor, refIso);
  const cycleIndex = Math.floor(diff / 7);
  const periodStart = addDaysISO(anchor, cycleIndex * 7);
  const periodEnd = addDaysISO(periodStart, 6);
  return {
    periodStart,
    periodEnd,
    periodKey: `weekly:${periodStart}`,
  };
}

function findPaymentForPeriod(vehicle, periodKey) {
  if (!Array.isArray(vehicle.payments)) return null;
  return vehicle.payments.find((p) => p.periodKey === periodKey) || null;
}

function formatThaiRangeShort(startIso, endIso) {
  if (startIso === endIso) return formatThaiShortDate(startIso);
  return `${formatThaiShortDate(startIso)} – ${formatThaiShortDate(endIso)}`;
}

/** Count prior unpaid weekly cycles since packageStartDate where vehicle actually parked. */
function getPriorUnpaidWeeklyCycles(vehicle, currentCycleStart, unitRate) {
  const anchor = vehicle.packageStartDate || vehicle.firstSeen || getTodayISO();
  if (anchor >= currentCycleStart) return [];
  const unpaid = [];
  let cursor = anchor;
  let guard = 0;
  while (cursor < currentCycleStart && guard < 104) {
    const end = addDaysISO(cursor, 6);
    const pKey = `weekly:${cursor}`;
    const hasParked = vehicle.dates.some((d) => d >= cursor && d <= end);
    const paid = findPaymentForPeriod(vehicle, pKey);
    if (hasParked && !paid) {
      unpaid.push({
        periodKey: pKey,
        packageType: "weekly",
        periodStart: cursor,
        periodEnd: end,
        amount: unitRate,
      });
    }
    cursor = addDaysISO(cursor, 7);
    guard++;
  }
  return unpaid;
}

/**
 * Evaluate a vehicle's billing status for a reference date & billing window.
 * Used uniformly across Billing View, Topbar KPI, Grid Summary, and Modal.
 */
function evaluateVehicleBilling(vehicle, refIso, windowStart, windowEnd) {
  const pkg = vehicle.billingPackage || "daily";
  const unitRate = getEffectiveUnitRate(vehicle);
  const isCustomPrice =
    vehicle.customPrice !== null && vehicle.customPrice !== undefined;
  const startFloor = vehicle.packageStartDate || vehicle.firstSeen || getTodayISO();

  if (pkg === "monthly") {
    const cutoff = getEffectiveMonthlyCutoff(vehicle);
    const cycle = getMonthlyCycleForDate(refIso, cutoff);
    if (startFloor > cycle.periodEnd) {
      return {
        applicable: false,
        pkg,
        unitRate,
        isCustomPrice,
        cutoff,
        cycle,
        parkedDays: [],
        totalAmount: 0,
        paidAmount: 0,
        unpaidAmount: 0,
        status: "none",
        unpaidEntries: [],
        paidKeys: [],
        payment: null,
        priorUnpaid: [],
      };
    }
    const parkedDays = vehicle.dates.filter(
      (d) => d >= cycle.periodStart && d <= cycle.periodEnd
    );
    const payment = findPaymentForPeriod(vehicle, cycle.periodKey);
    const amount = payment ? payment.amount : unitRate;
    return {
      applicable: true,
      pkg,
      unitRate,
      isCustomPrice,
      cutoff,
      cycle,
      parkedDays,
      totalAmount: amount,
      paidAmount: payment ? payment.amount : 0,
      unpaidAmount: payment ? 0 : unitRate,
      status: payment ? "paid" : "unpaid",
      unpaidEntries: payment
        ? []
        : [
            {
              periodKey: cycle.periodKey,
              packageType: "monthly",
              periodStart: cycle.periodStart,
              periodEnd: cycle.periodEnd,
              amount: unitRate,
            },
          ],
      paidKeys: payment ? [cycle.periodKey] : [],
      payment,
      priorUnpaid: [],
    };
  }

  if (pkg === "weekly") {
    if (startFloor > windowEnd) {
      return {
        applicable: false,
        pkg,
        unitRate,
        isCustomPrice,
        cycle: null,
        parkedDays: [],
        totalAmount: 0,
        paidAmount: 0,
        unpaidAmount: 0,
        status: "none",
        unpaidEntries: [],
        paidKeys: [],
        payment: null,
        priorUnpaid: [],
      };
    }
    const targetRef = refIso >= startFloor ? refIso : startFloor;
    const cycle = getWeeklyCycleForDate(targetRef, startFloor);
    const parkedDays = vehicle.dates.filter(
      (d) => d >= cycle.periodStart && d <= cycle.periodEnd
    );
    const payment = findPaymentForPeriod(vehicle, cycle.periodKey);
    const priorUnpaid = getPriorUnpaidWeeklyCycles(vehicle, cycle.periodStart, unitRate);
    const daysLeft = daysBetweenISO(refIso, cycle.periodEnd) + 1;

    return {
      applicable: true,
      pkg,
      unitRate,
      isCustomPrice,
      cycle,
      daysLeft,
      parkedDays,
      totalAmount: payment ? payment.amount : unitRate,
      paidAmount: payment ? payment.amount : 0,
      unpaidAmount: payment ? 0 : unitRate,
      status: payment ? "paid" : "unpaid",
      unpaidEntries: payment
        ? []
        : [
            {
              periodKey: cycle.periodKey,
              packageType: "weekly",
              periodStart: cycle.periodStart,
              periodEnd: cycle.periodEnd,
              amount: unitRate,
            },
          ],
      paidKeys: payment ? [cycle.periodKey] : [],
      payment,
      priorUnpaid,
    };
  }

  // Daily package: billed per checked date inside [windowStart, windowEnd]
  const parkedDays = vehicle.dates.filter(
    (d) => d >= windowStart && d <= windowEnd
  );
  if (parkedDays.length === 0) {
    return {
      applicable: false,
      pkg: "daily",
      unitRate,
      isCustomPrice,
      cycle: { periodStart: windowStart, periodEnd: windowEnd, periodKey: "" },
      parkedDays: [],
      paidDays: [],
      unpaidDays: [],
      totalAmount: 0,
      paidAmount: 0,
      unpaidAmount: 0,
      status: "none",
      unpaidEntries: [],
      paidKeys: [],
      payment: null,
      priorUnpaid: [],
    };
  }

  const paidDays = [];
  const unpaidDays = [];
  const unpaidEntries = [];
  const paidKeys = [];
  let paidAmount = 0;
  let unpaidAmount = 0;
  let latestPayment = null;

  parkedDays.forEach((d) => {
    const pKey = `daily:${d}`;
    const pay = findPaymentForPeriod(vehicle, pKey);
    if (pay) {
      paidDays.push(d);
      paidKeys.push(pKey);
      paidAmount += pay.amount;
      latestPayment = pay;
    } else {
      unpaidDays.push(d);
      unpaidAmount += unitRate;
      unpaidEntries.push({
        periodKey: pKey,
        packageType: "daily",
        periodStart: d,
        periodEnd: d,
        amount: unitRate,
      });
    }
  });

  return {
    applicable: true,
    pkg: "daily",
    unitRate,
    isCustomPrice,
    cycle: { periodStart: windowStart, periodEnd: windowEnd, periodKey: "" },
    parkedDays,
    paidDays,
    unpaidDays,
    totalAmount: paidAmount + unpaidAmount,
    paidAmount,
    unpaidAmount,
    status: unpaidDays.length === 0 ? "paid" : "unpaid",
    unpaidEntries,
    paidKeys,
    payment: latestPayment,
    priorUnpaid: [],
  };
}

/** Evaluate a vehicle's payment status specifically on a single date (for Quick Check-in / Today Cards). */
function evaluateVehicleBillingOnDate(vehicle, isoDate) {
  const pkg = vehicle.billingPackage || "daily";
  if (pkg === "daily") {
    const unitRate = getEffectiveUnitRate(vehicle);
    const pKey = `daily:${isoDate}`;
    const payment = findPaymentForPeriod(vehicle, pKey);
    const parked = isCheckedOn(vehicle, isoDate);
    return {
      pkg,
      unitRate,
      cycle: { periodStart: isoDate, periodEnd: isoDate, periodKey: pKey },
      applicable: parked,
      totalAmount: payment ? payment.amount : unitRate,
      paidAmount: payment ? payment.amount : 0,
      unpaidAmount: parked && !payment ? unitRate : 0,
      status: !parked ? "none" : payment ? "paid" : "unpaid",
      unpaidEntries:
        parked && !payment
          ? [{ periodKey: pKey, packageType: "daily", periodStart: isoDate, periodEnd: isoDate, amount: unitRate }]
          : [],
      paidKeys: payment ? [pKey] : [],
      payment,
    };
  }
  return evaluateVehicleBilling(vehicle, isoDate, isoDate, isoDate);
}

let confirmResolver = null;

function askConfirm({
  title = "ยืนยันการทำรายการ",
  message = "ต้องการดำเนินการต่อใช่ไหม?",
  confirmText = "ยืนยัน",
  danger = true,
} = {}) {
  return new Promise((resolve) => {
    confirmResolver = resolve;
    els.confirmModalTitle.textContent = title;
    els.confirmModalMessage.textContent = message;
    els.btnOkConfirmModal.textContent = confirmText;
    els.btnOkConfirmModal.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;
    els.confirmModal.showModal();
  });
}

function resolveConfirm(result) {
  if (els.confirmModal.open) {
    els.confirmModal.close();
  }
  if (confirmResolver) {
    const fn = confirmResolver;
    confirmResolver = null;
    fn(Boolean(result));
  }
}

let importModeResolver = null;

function askImportMode({ message = "", newCount = 0 } = {}) {
  return new Promise((resolve) => {
    importModeResolver = resolve;
    els.importModeMessage.textContent = message;
    els.btnImportMerge.disabled = newCount === 0;
    els.btnImportMerge.textContent =
      newCount > 0 ? `ผสานเพิ่มเฉพาะคันใหม่ (+${newCount})` : "ผสานเพิ่ม (ไม่มีคันใหม่)";
    els.importModeModal.showModal();
  });
}

function resolveImportMode(mode) {
  if (els.importModeModal.open) {
    els.importModeModal.close();
  }
  if (importModeResolver) {
    const fn = importModeResolver;
    importModeResolver = null;
    fn(mode || null);
  }
}

let pendingPaymentContext = null;

function setPaymentMethodChip(methodText) {
  els.payMethodChips.forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.method === methodText);
  });
}

function openPaymentModal(vehicleId, entries, metaLabel = "", onAfterPay = null) {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v || !Array.isArray(entries) || entries.length === 0) return;

  const defaultTotal = entries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  pendingPaymentContext = {
    vehicleId: v.id,
    entries: entries.map((e) => ({ ...e })),
    defaultTotal,
    onAfterPay,
  };

  els.payModalPlate.textContent = v.plate;
  const pkgLabel = getPackageMeta(v.billingPackage).label;
  const rangeTxt =
    entries.length === 1
      ? formatThaiRangeShort(entries[0].periodStart, entries[0].periodEnd)
      : `${entries.length} วัน (${formatThaiShortDate(entries[0].periodStart)} – ${formatThaiShortDate(entries[entries.length - 1].periodEnd)})`;
  els.payModalMeta.textContent = metaLabel || `${pkgLabel} • ${rangeTxt} • ยอดมาตรฐาน ${formatBaht(defaultTotal)}`;
  els.payAmountInput.value = String(defaultTotal);
  els.payNoteInput.value = "เงินสด";
  setPaymentMethodChip("เงินสด");
  els.paymentModal.showModal();
}

function markPeriodsPaid(vehicleId, entries, payNote = "") {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v || !Array.isArray(entries) || entries.length === 0) return;

  const map = new Map((v.payments || []).map((p) => [p.periodKey, p]));
  let addedAmount = 0;
  entries.forEach((e) => {
    const entry = normalizePaymentEntry({
      ...e,
      paidAt: state.activeDate || getTodayISO(),
      note: payNote,
    });
    if (entry) {
      map.set(entry.periodKey, entry);
      addedAmount += entry.amount;
    }
  });
  v.payments = Array.from(map.values()).sort((a, b) =>
    a.periodStart.localeCompare(b.periodStart)
  );
  syncVehicleUpsert(v);
  renderAll();
  showToast(`✓ บันทึกรับเงิน ${v.plate} จำนวน ${formatBaht(addedAmount)} แล้ว`);
}

async function unmarkPeriodsPaid(vehicleId, periodKeys, skipConfirm = false) {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v || !Array.isArray(periodKeys) || periodKeys.length === 0) return false;
  if (!skipConfirm) {
    const ok = await askConfirm({
      title: "ยืนยันยกเลิกการจ่ายเงิน",
      message: `ต้องการยกเลิกสถานะจ่ายเงินของรถ "${v.plate}" จำนวน ${periodKeys.length} รายการใช่ไหม?`,
      confirmText: "ยกเลิกการจ่าย",
      danger: true,
    });
    if (!ok) return false;
  }
  const drop = new Set(periodKeys);
  v.payments = (v.payments || []).filter((p) => !drop.has(p.periodKey));
  syncVehicleUpsert(v);
  renderAll();
  showToast(`ยกเลิกสถานะจ่ายเงินของ ${v.plate} แล้ว`);
  return true;
}

function renewWeeklyFromDate(vehicleId, startIso) {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v) return;
  v.packageStartDate = startIso;
  syncVehicleUpsert(v);
  renderAll();
  showToast(`ตั้งวันเริ่มรอบรายสัปดาห์ใหม่ของ ${v.plate} เป็น ${formatThaiShortDate(startIso)} แล้ว`);
}

function isNewBadge(vehicle) {
  return vehicle.type === "new";
}

function isCheckedOn(vehicle, isoDate) {
  return vehicle.dates.includes(isoDate);
}

function isCheckedInShift(vehicle, isoDate, shift) {
  if (shift === "morning") return Array.isArray(vehicle.morningDates) && vehicle.morningDates.includes(isoDate);
  if (shift === "evening") return Array.isArray(vehicle.eveningDates) && vehicle.eveningDates.includes(isoDate);
  return false;
}

function getDayShiftState(vehicle, isoDate) {
  const hasM = isCheckedInShift(vehicle, isoDate, "morning");
  const hasE = isCheckedInShift(vehicle, isoDate, "evening");
  if (hasM && hasE) return "both";
  if (hasM) return "morning";
  if (hasE) return "evening";
  if (isCheckedOn(vehicle, isoDate)) return "legacy";
  return "none";
}

function createShiftStatusBadges(vehicle, isoDate) {
  const st = getDayShiftState(vehicle, isoDate);
  const badges = [];
  if (st === "morning" || st === "both") {
    const m = document.createElement("span");
    m.className = "badge badge-shift-morning";
    m.textContent = "☀️ เช้า";
    badges.push(m);
  }
  if (st === "evening" || st === "both") {
    const e = document.createElement("span");
    e.className = "badge badge-shift-evening";
    e.textContent = "🌙 เย็น";
    badges.push(e);
  }
  if (st === "legacy") {
    const l = document.createElement("span");
    l.className = "badge badge-shift-legacy";
    l.textContent = "✓ เดิม";
    badges.push(l);
  }
  return badges;
}

function ensureCheckedInShift(vehicle, isoDate, shift = state.activeShift) {
  if (!Array.isArray(vehicle.morningDates)) vehicle.morningDates = [];
  if (!Array.isArray(vehicle.eveningDates)) vehicle.eveningDates = [];
  const targetArr = shift === "evening" ? vehicle.eveningDates : vehicle.morningDates;
  let changed = false;
  if (!targetArr.includes(isoDate)) {
    targetArr.push(isoDate);
    targetArr.sort();
    changed = true;
  }
  if (!vehicle.dates.includes(isoDate)) {
    vehicle.dates.push(isoDate);
    vehicle.dates.sort();
    changed = true;
  }
  return changed;
}

function toggleCheckDate(vehicleId, isoDate, shift = state.activeShift) {
  const v = state.vehicles.find((item) => item.id === vehicleId);
  if (!v) return;
  if (!Array.isArray(v.morningDates)) v.morningDates = [];
  if (!Array.isArray(v.eveningDates)) v.eveningDates = [];

  const targetArr = shift === "evening" ? v.eveningDates : v.morningDates;
  const otherArr = shift === "evening" ? v.morningDates : v.eveningDates;
  const shiftMeta = getShiftMeta(shift);

  const idx = targetArr.indexOf(isoDate);
  if (idx >= 0) {
    targetArr.splice(idx, 1);
    if (!otherArr.includes(isoDate)) {
      const dateIdx = v.dates.indexOf(isoDate);
      if (dateIdx >= 0) v.dates.splice(dateIdx, 1);
    }
    showToast(`ยกเลิกติ๊ก${shiftMeta.label} ${v.plate} วันที่ ${formatThaiShortDate(isoDate)}`);
  } else {
    targetArr.push(isoDate);
    targetArr.sort();
    if (!v.dates.includes(isoDate)) {
      v.dates.push(isoDate);
      v.dates.sort();
    }
    if (isoDate === state.activeDate) {
      state.recentCheckedVehicleId = v.id;
    }
    showToast(`${shiftMeta.icon} ติ๊กมาจอด (${shiftMeta.label}): ${v.plate}`);
  }
  syncVehicleUpsert(v);
  renderAll();
}

function syncShiftToggleUI() {
  const isMorning = state.activeShift === "morning";
  els.btnShiftMorning.classList.toggle("active", isMorning);
  els.btnShiftMorning.setAttribute("aria-pressed", isMorning ? "true" : "false");
  els.btnShiftEvening.classList.toggle("active", !isMorning);
  els.btnShiftEvening.setAttribute("aria-pressed", !isMorning ? "true" : "false");
  const meta = getShiftMeta(state.activeShift);
  els.btnQuickSubmit.textContent = `${meta.icon} เช็ก${meta.label}`;
}

function setActiveShift(shift) {
  state.activeShift = shift === "evening" ? "evening" : "morning";
  syncShiftToggleUI();
  renderAll();
}

function addVehicleAndCheck(plateRaw, billingPackage, vehicleKind, note, isoDate, autoOpenPay = false) {
  const displayPlate = cleanPlateDisplay(plateRaw);
  const norm = normalizePlate(displayPlate);
  if (!norm) {
    showToast("กรุณากรอกเลขทะเบียนรถก่อนครับ");
    return;
  }

  const duplicate = state.vehicles.find((v) => normalizePlate(v.plate) === norm);
  if (duplicate) {
    const shiftMeta = getShiftMeta(state.activeShift);
    if (ensureCheckedInShift(duplicate, isoDate, state.activeShift)) {
      syncVehicleUpsert(duplicate);
    }
    state.recentCheckedVehicleId = duplicate.id;
    showToast(`รถทะเบียน ${duplicate.plate} มีในสมุดแล้ว — ติ๊ก${shiftMeta.label}ให้เรียบร้อย`);
    els.plateSearchInput.value = "";
    state.searchQuery = "";
    state.quickNewKindOverride = null;
    state.quickNewPackageOverride = null;
    renderAll();
    if (autoOpenPay) {
      const ev = evaluateVehicleBillingOnDate(duplicate, isoDate);
      if (ev.status === "unpaid" && ev.unpaidEntries.length > 0) {
        openPaymentModal(duplicate.id, ev.unpaidEntries);
      }
    }
    return;
  }

  const resolvedKind = normalizeVehicleKind(vehicleKind, displayPlate);
  const resolvedPkg = BILLING_PACKAGE_MAP[billingPackage] ? billingPackage : "daily";
  const resolvedType = resolvedPkg === "daily" ? "new" : "regular";

  const newVehicle = {
    id: makeId(),
    plate: displayPlate,
    plateNorm: norm,
    vehicleKind: resolvedKind,
    type: resolvedType,
    note: (note || "").trim().slice(0, 300),
    firstSeen: isoDate,
    dates: [isoDate],
    morningDates: state.activeShift === "morning" ? [isoDate] : [],
    eveningDates: state.activeShift === "evening" ? [isoDate] : [],
    billingPackage: resolvedPkg,
    customPrice: null,
    monthlyCutoffOverride: null,
    packageStartDate: isoDate,
    payments: [],
    updatedAtMs: Date.now(),
  };

  state.vehicles.unshift(newVehicle);
  state.recentCheckedVehicleId = newVehicle.id;
  syncVehicleUpsert(newVehicle);
  els.plateSearchInput.value = "";
  state.searchQuery = "";
  state.quickNewKindOverride = null;
  state.quickNewPackageOverride = null;
  state.duplicateWarning = null;
  const kindMeta = getVehicleKindMeta(resolvedKind);
  const pkgMeta = getPackageMeta(resolvedPkg);
  const shiftMeta = getShiftMeta(state.activeShift);
  showToast(`เพิ่ม${kindMeta.label} "${displayPlate}" (${pkgMeta.label}) และติ๊ก${shiftMeta.label}แล้ว!`);
  renderAll();

  if (autoOpenPay) {
    const ev = evaluateVehicleBillingOnDate(newVehicle, isoDate);
    if (ev.status === "unpaid" && ev.unpaidEntries.length > 0) {
      openPaymentModal(newVehicle.id, ev.unpaidEntries);
      return;
    }
  }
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
  const shiftMeta = getShiftMeta(state.activeShift);
  if (ensureCheckedInShift(vehicle, state.activeDate, state.activeShift)) {
    syncVehicleUpsert(vehicle);
    showToast(`${shiftMeta.icon} ติ๊กมาจอด (${shiftMeta.label}): ${vehicle.plate}`);
  } else {
    showToast(`✓ ${vehicle.plate} ติ๊ก${shiftMeta.label}แล้ววันนี้`);
  }
  state.recentCheckedVehicleId = vehicle.id;
  els.plateSearchInput.value = "";
  state.searchQuery = "";
  state.quickNewKindOverride = null;
  state.quickNewPackageOverride = null;
  state.duplicateWarning = null;
  renderAll();
  els.plateSearchInput.focus();
}

function canQuickEnterAdd(raw, kind) {
  if (extractPlateMainDigits(raw)) return true;
  if (kind === "tricycle") return true;
  return state.quickNewKindOverride === "no_plate";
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

  const quickPkgEl = document.getElementById("quickNewPackage");
  const quickKindEl = document.getElementById("quickNewKind");
  const quickNoteEl = document.getElementById("quickNewNote");

  const pkg = quickPkgEl ? quickPkgEl.value : (state.quickNewPackageOverride || "daily");
  const kind = quickKindEl ? quickKindEl.value : (state.quickNewKindOverride || detectVehicleKind(raw));
  const note = quickNoteEl ? quickNoteEl.value : "";

  if (!canQuickEnterAdd(raw, kind)) {
    showToast("ไม่มีตัวเลขในทะเบียน — หากต้องการเพิ่มรถไม่มีทะเบียน กรุณากดปุ่ม + เพิ่มด้านล่าง");
    return;
  }

  addVehicleAndCheck(raw, pkg, kind, note, state.activeDate);
}

function setQuickInputMode(mode, focusInput = false) {
  const resolved = mode === "numeric" ? "numeric" : "text";
  state.inputMode = resolved;
  localStorage.setItem(INPUT_MODE_KEY, resolved);
  els.plateSearchInput.setAttribute("inputmode", resolved);
  els.plateSearchInput.placeholder =
    resolved === "numeric"
      ? "โหมดตัวเลขไว: พิมพ์เลขท้ายทะเบียน เช่น 1234 หรือ 234..."
      : "พิมพ์เลขทะเบียน เช่น กข 1234, 9988 หรือเลขท้าย 3-4 หลัก...";
  els.btnModeFull.classList.toggle("active", resolved === "text");
  els.btnModeFull.setAttribute("aria-pressed", resolved === "text" ? "true" : "false");
  els.btnModeNumeric.classList.toggle("active", resolved === "numeric");
  els.btnModeNumeric.setAttribute("aria-pressed", resolved === "numeric" ? "true" : "false");
  if (focusInput) {
    els.plateSearchInput.focus();
  }
}

function renderRecentCheckinBar() {
  if (!state.recentCheckedVehicleId || state.searchQuery.trim()) {
    els.recentCheckinBar.hidden = true;
    els.recentCheckinBar.innerHTML = "";
    return;
  }

  const v = state.vehicles.find((item) => item.id === state.recentCheckedVehicleId);
  if (!v) {
    state.recentCheckedVehicleId = null;
    els.recentCheckinBar.hidden = true;
    els.recentCheckinBar.innerHTML = "";
    return;
  }

  const dateEval = evaluateVehicleBillingOnDate(v, state.activeDate);
  els.recentCheckinBar.innerHTML = "";

  const info = document.createElement("div");
  info.className = "recent-checkin-info";

  const lead = document.createElement("span");
  lead.style.fontWeight = "700";
  lead.style.color = "var(--success)";
  lead.textContent = "✓ เพิ่งติ๊ก:";

  const platePill = document.createElement("span");
  platePill.className = "plate-pill";
  platePill.textContent = v.plate;

  const pkgBadge = createPackageBadge(v.billingPackage);

  const payBadge = document.createElement("span");
  if (dateEval.status === "paid") {
    payBadge.className = "badge badge-paid";
    payBadge.textContent = `✓ จ่ายแล้ว (${formatBaht(dateEval.paidAmount)})`;
  } else if (dateEval.status === "unpaid") {
    payBadge.className = "badge badge-unpaid";
    payBadge.textContent = `ค้าง ${formatBaht(dateEval.unpaidAmount)}`;
  } else {
    payBadge.className = "badge badge-pkg-daily";
    payBadge.textContent = `${formatBaht(dateEval.unitRate)}/วัน`;
  }

  info.append(lead, platePill, ...createShiftStatusBadges(v, state.activeDate), pkgBadge, payBadge);

  const actions = document.createElement("div");
  actions.className = "recent-checkin-actions";

  if (dateEval.status === "unpaid" && dateEval.unpaidEntries.length > 0) {
    const payBtn = document.createElement("button");
    payBtn.type = "button";
    payBtn.className = "btn btn-success btn-mini";
    payBtn.textContent = `฿ รับเงิน ${formatBaht(dateEval.unpaidAmount)}`;
    payBtn.addEventListener("click", () => {
      openPaymentModal(v.id, dateEval.unpaidEntries);
    });
    actions.appendChild(payBtn);
  }

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "btn btn-ghost btn-mini";
  editBtn.textContent = "แก้ไข";
  editBtn.addEventListener("click", () => openVehicleModal(v.id));

  const dismissBtn = document.createElement("button");
  dismissBtn.type = "button";
  dismissBtn.className = "btn btn-ghost btn-mini";
  dismissBtn.setAttribute("aria-label", "ปิดแถบนี้");
  dismissBtn.textContent = "✕";
  dismissBtn.addEventListener("click", () => {
    state.recentCheckedVehicleId = null;
    renderRecentCheckinBar();
  });

  actions.append(editBtn, dismissBtn);
  els.recentCheckinBar.append(info, actions);
  els.recentCheckinBar.hidden = false;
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
    if (state.filterPackage !== "all" && v.billingPackage !== state.filterPackage) return false;
    if (state.filterType === "regular" && v.type !== "regular") return false;
    if (state.filterType === "new" && v.type !== "new") return false;
    if (state.filterType === "checked-active" && !isCheckedOn(v, state.activeDate)) return false;
    if (state.filterType === "checked-morning" && !isCheckedInShift(v, state.activeDate, "morning")) return false;
    if (state.filterType === "checked-evening" && !isCheckedInShift(v, state.activeDate, "evening")) return false;
    if (
      state.filterType === "morning-only" &&
      (!isCheckedInShift(v, state.activeDate, "morning") || isCheckedInShift(v, state.activeDate, "evening"))
    ) {
      return false;
    }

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

function computeBillingSummary(vehiclesList, refIso) {
  const globalCycle = getMonthlyCycleForDate(refIso, state.billingSettings.monthlyCutoffDay);
  const rows = [];
  let totalBilled = 0;
  let totalPaid = 0;
  let totalUnpaid = 0;
  let paidCount = 0;
  let unpaidCount = 0;
  const byPackage = {
    monthly: { billed: 0, paid: 0 },
    weekly: { billed: 0, paid: 0 },
    daily: { billed: 0, paid: 0 },
  };

  vehiclesList.forEach((v) => {
    const evalRes = evaluateVehicleBilling(v, refIso, globalCycle.periodStart, globalCycle.periodEnd);
    if (!evalRes.applicable) return;
    rows.push({ vehicle: v, eval: evalRes });
    totalBilled += evalRes.totalAmount;
    totalPaid += evalRes.paidAmount;
    totalUnpaid += evalRes.unpaidAmount;
    if (evalRes.status === "paid") paidCount++;
    if (evalRes.status === "unpaid") unpaidCount++;
    byPackage[evalRes.pkg].billed += evalRes.totalAmount;
    byPackage[evalRes.pkg].paid += evalRes.paidAmount;
  });

  return {
    globalCycle,
    rows,
    totalBilled,
    totalPaid,
    totalUnpaid,
    paidCount,
    unpaidCount,
    byPackage,
  };
}

function renderStats() {
  const d = state.activeDate;
  els.todayLabel.textContent = formatThaiShortDate(d);

  const checkedToday = state.vehicles.filter((v) => isCheckedOn(v, d));
  const morningTodayCount = state.vehicles.filter((v) => isCheckedInShift(v, d, "morning")).length;
  const eveningTodayCount = state.vehicles.filter((v) => isCheckedInShift(v, d, "evening")).length;
  const newToday = state.vehicles.filter((v) => v.firstSeen === d && isCheckedOn(v, d));
  const monthlyCount = state.vehicles.filter((v) => v.billingPackage === "monthly").length;
  const weeklyCount = state.vehicles.filter((v) => v.billingPackage === "weekly").length;
  const dailyCount = state.vehicles.filter((v) => v.billingPackage === "daily").length;

  els.statTodayCount.textContent = String(checkedToday.length);
  els.statTodayBreakdown.textContent = `เช้า ${morningTodayCount} • เย็น ${eveningTodayCount} | ${formatKindBreakdown(checkedToday)}`;

  els.statNewTodayCount.textContent = String(newToday.length);
  els.statNewBreakdown.textContent = formatKindBreakdown(newToday);

  els.statTotalVehicles.textContent = String(state.vehicles.length);
  els.statTotalBreakdown.textContent = `เดือน ${monthlyCount} • สัปดาห์ ${weeklyCount} • วัน ${dailyCount}`;

  const summary = computeBillingSummary(state.vehicles, state.billingRefDate);
  els.statBillingPeriodLabel.textContent = formatThaiRangeShort(
    summary.globalCycle.periodStart,
    summary.globalCycle.periodEnd
  );
  els.statRevenueCollected.textContent = formatBaht(summary.totalPaid);
  els.statRevenueBreakdown.textContent = `ค้างชำระ ${summary.unpaidCount} คัน (${formatBaht(summary.totalUnpaid)})`;
}

function renderInstantResult() {
  const raw = state.searchQuery.trim();
  els.btnClearSearch.hidden = !raw;
  els.btnQuickSubmit.hidden = !raw;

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
      const shiftMeta = getShiftMeta(state.activeShift);
      const checkedInShift = isCheckedInShift(v, state.activeDate, state.activeShift);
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

      const pkgBadge = createPackageBadge(v.billingPackage);
      const shiftBadges = createShiftStatusBadges(v, state.activeDate);

      const dateEval = evaluateVehicleBillingOnDate(v, state.activeDate);
      const payBadge = document.createElement("span");
      if (dateEval.status === "paid") {
        payBadge.className = "badge badge-paid";
        payBadge.textContent = `✓ จ่ายแล้ว (${formatBaht(dateEval.paidAmount)})`;
      } else if (dateEval.status === "unpaid") {
        payBadge.className = "badge badge-unpaid";
        payBadge.textContent = `ค้าง ${formatBaht(dateEval.unpaidAmount)}`;
      } else {
        payBadge.className = "badge badge-pkg-daily";
        payBadge.textContent = `${formatBaht(dateEval.unitRate)}/วัน`;
      }

      const countSpan = document.createElement("span");
      countSpan.style.fontSize = "0.85rem";
      countSpan.style.color = "#475569";
      const lastDate = v.dates.length ? formatThaiShortDate(v.dates[v.dates.length - 1]) : "ยังไม่เคยติ๊ก";
      countSpan.textContent = `${v.note ? `${v.note} • ` : ""}เคยมา ${v.dates.length} วัน (ล่าสุด: ${lastDate})`;

      info.append(plateSpan, kindBadge, pkgBadge, ...shiftBadges, payBadge, countSpan);

      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.flexWrap = "wrap";
      actions.style.gap = "6px";

      const tickBtn = document.createElement("button");
      tickBtn.type = "button";
      tickBtn.className = checkedInShift ? "btn btn-secondary" : "btn btn-success";
      const isSingleEnterTarget = enterCandidates.length === 1 && isCandidate;
      tickBtn.textContent = checkedInShift
        ? `✓ ติ๊ก${shiftMeta.label}แล้ว (กดยกเลิก)`
        : isSingleEnterTarget
          ? `${shiftMeta.icon} ติ๊กมา (${shiftMeta.label}) (Enter)`
          : `${shiftMeta.icon} ติ๊กมา (${shiftMeta.label})`;
      tickBtn.addEventListener("click", () => {
        if (state.duplicateWarning && !checkedInShift) {
          checkInExistingFromQuick(v);
        } else {
          state.duplicateWarning = null;
          toggleCheckDate(v.id, state.activeDate, state.activeShift);
        }
      });

      actions.appendChild(tickBtn);

      if (dateEval.status === "unpaid" && dateEval.unpaidEntries.length > 0) {
        const payBtn = document.createElement("button");
        payBtn.type = "button";
        payBtn.className = "btn btn-primary";
        payBtn.textContent = `฿ รับเงิน ${formatBaht(dateEval.unpaidAmount)}`;
        payBtn.addEventListener("click", () => {
          openPaymentModal(v.id, dateEval.unpaidEntries);
        });
        actions.appendChild(payBtn);
      }

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-ghost";
      editBtn.textContent = "แก้ไข";
      editBtn.addEventListener("click", () => openVehicleModal(v.id));

      actions.appendChild(editBtn);
      row.append(info, actions);
      list.appendChild(row);
    });

    container.appendChild(list);
  }

  // If no exact match exists, offer quick "Add New Vehicle" banner
  if (!exactMatch) {
    const detectedKind = detectVehicleKind(raw);
    const selectedKind = state.quickNewKindOverride || detectedKind;
    const selectedPkg = state.quickNewPackageOverride || "daily";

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

    const pkgSelect = document.createElement("select");
    pkgSelect.id = "quickNewPackage";
    pkgSelect.setAttribute("aria-label", "แพ็คเกจการจอด");
    const refreshPkgOptions = (kindKey) => {
      const curVal = pkgSelect.value || selectedPkg;
      pkgSelect.innerHTML = "";
      [
        { key: "daily", label: "รายวัน" },
        { key: "weekly", label: "รายสัปดาห์" },
        { key: "monthly", label: "รายเดือน" },
      ].forEach((p) => {
        const opt = document.createElement("option");
        opt.value = p.key;
        opt.textContent = `${p.label} (${formatBaht(getDefaultRate(kindKey, p.key))})`;
        pkgSelect.appendChild(opt);
      });
      pkgSelect.value = BILLING_PACKAGE_MAP[curVal] ? curVal : selectedPkg;
    };
    refreshPkgOptions(selectedKind);
    pkgSelect.value = selectedPkg;

    kindSelect.addEventListener("change", () => {
      state.quickNewKindOverride = kindSelect.value;
      refreshPkgOptions(kindSelect.value);
    });
    pkgSelect.addEventListener("change", () => {
      state.quickNewPackageOverride = pkgSelect.value;
    });

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.maxLength = 300;
    noteInput.placeholder = "หมายเหตุ (เช่น ชื่อ/สีรถ/ร้าน)";
    noteInput.id = "quickNewNote";
    noteInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        handleQuickEnter();
      }
    });

    inputs.append(kindSelect, pkgSelect, noteInput);
    left.append(title, inputs);

    const actionWrap = document.createElement("div");
    actionWrap.className = "instant-new-actions";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary";
    const willEnterAdd = enterCandidates.length === 0 && canQuickEnterAdd(raw, selectedKind);
    addBtn.textContent = willEnterAdd
      ? `+ เพิ่ม "${cleanPlateDisplay(raw)}" และติ๊ก (Enter)`
      : `+ เพิ่ม "${cleanPlateDisplay(raw)}" เป็นคันใหม่`;
    addBtn.addEventListener("click", () => {
      addVehicleAndCheck(raw, pkgSelect.value, kindSelect.value, noteInput.value, state.activeDate);
    });

    const addAndPayBtn = document.createElement("button");
    addAndPayBtn.type = "button";
    addAndPayBtn.className = "btn btn-success";
    addAndPayBtn.textContent = `฿ เพิ่ม + ติ๊ก + รับเงินเลย`;
    addAndPayBtn.addEventListener("click", () => {
      addVehicleAndCheck(raw, pkgSelect.value, kindSelect.value, noteInput.value, state.activeDate, true);
    });

    actionWrap.append(addBtn, addAndPayBtn);
    newBox.append(left, actionWrap);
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
  spanTd.colSpan = daysInMonth + 2;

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
  btn.title = "คลิกเพื่อแก้ไขข้อมูล แพ็คเกจ หรือดูประวัติรถคันนี้";
  btn.addEventListener("click", () => openVehicleModal(v.id));

  const mainLine = document.createElement("div");
  mainLine.className = "plate-main";

  const plateTxt = document.createElement("span");
  plateTxt.textContent = v.plate;

  const kindBadge = createKindBadge(v.vehicleKind);
  const pkgMeta = getPackageMeta(v.billingPackage);
  const pkgBadge = document.createElement("span");
  pkgBadge.className = `badge ${pkgMeta.badgeClass}`;
  pkgBadge.textContent = pkgMeta.shortLabel;

  mainLine.append(plateTxt, kindBadge, pkgBadge);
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
    const shiftState = getDayShiftState(v, iso);
    if (shiftState !== "none") monthSum++;

    const td = document.createElement("td");
    if (iso === state.activeDate) {
      td.classList.add("is-active-day");
    }

    const tickBtn = document.createElement("button");
    tickBtn.type = "button";

    if (shiftState === "morning" || shiftState === "evening" || shiftState === "both") {
      tickBtn.className = "tick-btn is-split";
      const mHalf = document.createElement("span");
      mHalf.className = `tick-half is-morning${shiftState === "morning" || shiftState === "both" ? " is-on" : ""}`;
      mHalf.textContent = shiftState === "morning" || shiftState === "both" ? "ช" : "";

      const eHalf = document.createElement("span");
      eHalf.className = `tick-half is-evening${shiftState === "evening" || shiftState === "both" ? " is-on" : ""}`;
      eHalf.textContent = shiftState === "evening" || shiftState === "both" ? "ย" : "";

      tickBtn.append(mHalf, eHalf);
    } else if (shiftState === "legacy") {
      tickBtn.className = "tick-btn is-checked";
      tickBtn.textContent = "✓";
    } else {
      tickBtn.className = "tick-btn";
      tickBtn.textContent = "·";
    }

    const stateLabels = {
      both: "มาเช้าและเย็น",
      morning: "มาเฉพาะเช้า",
      evening: "มาเฉพาะเย็น",
      legacy: "มาจอดแล้ว (ข้อมูลเดิม)",
      none: "ยังไม่ติ๊ก",
    };
    const activeShiftLabel = getShiftMeta(state.activeShift).label;
    tickBtn.title = `${v.plate} วันที่ ${day}: ${stateLabels[shiftState]} (คลิกเพื่อติ๊ก/ยกเลิกรอบ${activeShiftLabel})`;
    tickBtn.setAttribute(
      "aria-label",
      `${v.plate} วันที่ ${day} ${stateLabels[shiftState]}`
    );
    tickBtn.addEventListener("click", () => toggleCheckDate(v.id, iso, state.activeShift));

    td.appendChild(tickBtn);
    tr.appendChild(td);
  }

  const sumTd = document.createElement("td");
  sumTd.className = "sum-col";
  sumTd.textContent = `${monthSum}`;
  tr.appendChild(sumTd);

  const monthStart = `${monthPrefix}-01`;
  const monthEnd = `${monthPrefix}-${String(daysInMonth).padStart(2, "0")}`;
  const refForRow =
    state.activeDate >= monthStart && state.activeDate <= monthEnd
      ? state.activeDate
      : monthEnd;
  const evalMonth = evaluateVehicleBilling(v, refForRow, monthStart, monthEnd);

  const feeTd = document.createElement("td");
  feeTd.className = "grid-fee-col";
  if (!evalMonth.applicable) {
    feeTd.textContent = "-";
    feeTd.style.color = "#94a3b8";
  } else if (evalMonth.status === "paid") {
    feeTd.classList.add("grid-fee-paid");
    const feeBtn = document.createElement("button");
    feeBtn.type = "button";
    feeBtn.className = "grid-fee-btn";
    feeBtn.title = "คลิกเพื่อดูข้อมูลรถและประวัติการจ่ายเงิน";
    feeBtn.textContent = `✓ ${formatBaht(evalMonth.paidAmount)}`;
    feeBtn.addEventListener("click", () => openVehicleModal(v.id));
    feeTd.appendChild(feeBtn);
  } else {
    feeTd.classList.add("grid-fee-unpaid");
    const feeBtn = document.createElement("button");
    feeBtn.type = "button";
    feeBtn.className = "grid-fee-btn";
    feeBtn.title = "คลิกเพื่อบันทึกรับเงิน";
    feeBtn.textContent = `ค้าง ${formatBaht(evalMonth.unpaidAmount)}`;
    feeBtn.addEventListener("click", () => {
      if (evalMonth.unpaidEntries.length > 0) {
        openPaymentModal(v.id, evalMonth.unpaidEntries);
      } else {
        openVehicleModal(v.id);
      }
    });
    feeTd.appendChild(feeBtn);
  }
  tr.appendChild(feeTd);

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

  const feeTh = document.createElement("th");
  feeTh.className = "grid-fee-col";
  feeTh.textContent = "ค่าจอด";
  headRow.appendChild(feeTh);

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

  if (state.pendingGridAutoScroll && state.activeTab === "grid") {
    state.pendingGridAutoScroll = false;
    scrollActiveDayIntoView();
  }
}

function scrollActiveDayIntoView() {
  const container = els.gridTableScroll;
  if (!container) return;
  const activeTh = els.gridHead.querySelector("th.is-active-day");
  if (!activeTh) return;
  const stickyTh = els.gridHead.querySelector("th.sticky-col");
  const stickyWidth = stickyTh ? stickyTh.offsetWidth : 120;
  const availableWidth = Math.max(0, container.clientWidth - stickyWidth);
  const targetLeft = activeTh.offsetLeft - stickyWidth - Math.max(0, (availableWidth - activeTh.offsetWidth) / 2);
  container.scrollLeft = Math.max(0, targetLeft);
}

function renderTodayCardsSection(titleText, kindClass, list) {
  if (list.length === 0) return;

  const section = document.createElement("section");
  const heading = document.createElement("h3");
  heading.className = `today-group-header ${kindClass}`;
  heading.textContent = `${titleText} (${list.length} คัน)`;

  const grid = document.createElement("div");
  grid.className = "today-cards";

  // Sort: checked in active shift first, then checked in other shift (e.g. morning-only when in evening mode), then unchecked
  const sortRank = (v) => {
    if (isCheckedInShift(v, state.activeDate, state.activeShift)) return 0;
    if (isCheckedOn(v, state.activeDate)) return 1;
    return 2;
  };
  const sorted = [...list].sort((a, b) => {
    const rDiff = sortRank(a) - sortRank(b);
    if (rDiff !== 0) return rDiff;
    return a.plate.localeCompare(b.plate, "th");
  });

  const shiftMeta = getShiftMeta(state.activeShift);

  sorted.forEach((v) => {
    const shiftState = getDayShiftState(v, state.activeDate);
    const checkedInShift = isCheckedInShift(v, state.activeDate, state.activeShift);
    const card = document.createElement("div");
    let cardClass = "today-card";
    if (shiftState === "evening" || shiftState === "both") {
      cardClass += " is-evening-checked";
    } else if (shiftState === "morning") {
      cardClass += " is-morning-only";
    } else if (shiftState === "legacy") {
      cardClass += " checked";
    }
    card.className = cardClass;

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
    const pkgBadge = createPackageBadge(v.billingPackage);
    const shiftBadges = createShiftStatusBadges(v, state.activeDate);
    const dateEval = evaluateVehicleBillingOnDate(v, state.activeDate);

    const payBadge = document.createElement("span");
    if (dateEval.status === "paid") {
      payBadge.className = "badge badge-paid";
      payBadge.textContent = `✓ จ่ายแล้ว`;
    } else if (dateEval.status === "unpaid") {
      payBadge.className = "badge badge-unpaid";
      payBadge.textContent = `ค้าง ${formatBaht(dateEval.unpaidAmount)}`;
    } else {
      payBadge.className = "badge badge-pkg-daily";
      payBadge.textContent = `${formatBaht(dateEval.unitRate)}/วัน`;
    }

    title.append(plateBtn, kindBadge, pkgBadge, ...shiftBadges, payBadge);

    const meta = document.createElement("div");
    meta.className = "today-card-meta";
    meta.textContent = `${v.note ? `${v.note} • ` : ""}สะสมทั้งหมด ${v.dates.length} วัน`;

    left.append(title, meta);

    const cardActions = document.createElement("div");
    cardActions.className = "today-card-actions";

    const tickBtn = document.createElement("button");
    tickBtn.type = "button";
    tickBtn.className = checkedInShift ? "btn btn-success" : "btn btn-secondary";
    tickBtn.textContent = checkedInShift
      ? `✓ ${shiftMeta.label}แล้ว`
      : `${shiftMeta.icon} ติ๊ก${shiftMeta.label}`;
    tickBtn.addEventListener("click", () => toggleCheckDate(v.id, state.activeDate, state.activeShift));
    cardActions.appendChild(tickBtn);

    if (dateEval.status === "unpaid" && dateEval.unpaidEntries.length > 0) {
      const payBtn = document.createElement("button");
      payBtn.type = "button";
      payBtn.className = "btn btn-mini";
      payBtn.textContent = `฿ รับ ${formatBaht(dateEval.unpaidAmount)}`;
      payBtn.addEventListener("click", () => openPaymentModal(v.id, dateEval.unpaidEntries));
      cardActions.appendChild(payBtn);
    }

    card.append(left, cardActions);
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

function renderBillingView() {
  const refIso = state.billingRefDate || state.activeDate;
  const vehicles = getFilteredVehicles();
  const summary = computeBillingSummary(vehicles, refIso);
  const { globalCycle } = summary;

  els.billingCycleLabel.textContent = `รอบบิล: ${formatThaiRangeShort(
    globalCycle.periodStart,
    globalCycle.periodEnd
  )}`;
  const cutoffDay = state.billingSettings.monthlyCutoffDay;
  els.billingCutoffBadge.textContent =
    cutoffDay === 31
      ? "ตัดรอบรายเดือนทุกสิ้นเดือน (31)"
      : `ตัดรอบรายเดือนทุกวันที่ ${cutoffDay}`;

  els.billingTotalAmount.textContent = formatBaht(summary.totalBilled);
  els.billingTotalSub.textContent = `${summary.rows.length} คันที่มีรายการ`;
  els.billingPaidAmount.textContent = formatBaht(summary.totalPaid);
  els.billingPaidSub.textContent = `${summary.paidCount} คันชำระครบแล้ว`;
  els.billingUnpaidAmount.textContent = formatBaht(summary.totalUnpaid);
  els.billingUnpaidSub.textContent = `${summary.unpaidCount} คันมียอดค้าง`;
  els.billingPackageBreakdown.textContent = `เดือน ${formatBaht(summary.byPackage.monthly.paid)}/${formatBaht(summary.byPackage.monthly.billed)} • สัปดาห์ ${formatBaht(summary.byPackage.weekly.paid)}/${formatBaht(summary.byPackage.weekly.billed)} • วัน ${formatBaht(summary.byPackage.daily.paid)}/${formatBaht(summary.byPackage.daily.billed)}`;

  let visibleRows = summary.rows;
  if (state.filterPaymentStatus === "unpaid") {
    visibleRows = visibleRows.filter((r) => r.eval.status === "unpaid");
  } else if (state.filterPaymentStatus === "paid") {
    visibleRows = visibleRows.filter((r) => r.eval.status === "paid");
  }

  const pkgOrder = { monthly: 0, weekly: 1, daily: 2 };
  visibleRows.sort((a, b) => {
    const aUnpaid = a.eval.status === "unpaid" ? 0 : 1;
    const bUnpaid = b.eval.status === "unpaid" ? 0 : 1;
    if (aUnpaid !== bUnpaid) return aUnpaid - bUnpaid;
    if (pkgOrder[a.eval.pkg] !== pkgOrder[b.eval.pkg]) {
      return pkgOrder[a.eval.pkg] - pkgOrder[b.eval.pkg];
    }
    return a.vehicle.plate.localeCompare(b.vehicle.plate, "th");
  });

  els.billingBody.innerHTML = "";
  if (visibleRows.length === 0) {
    els.emptyBillingState.hidden = false;
    return;
  }
  els.emptyBillingState.hidden = true;

  visibleRows.forEach(({ vehicle: v, eval: ev }) => {
    const tr = document.createElement("tr");
    if (ev.status === "unpaid") tr.classList.add("is-row-unpaid");

    // 1. Plate & Vehicle Info
    const plateTd = document.createElement("td");
    plateTd.className = "billing-cell-plate";
    const plateWrap = document.createElement("div");
    plateWrap.className = "billing-plate-wrap";
    const plateTop = document.createElement("div");
    plateTop.className = "billing-plate-top";

    const plateBtn = document.createElement("button");
    plateBtn.type = "button";
    plateBtn.className = "plate-cell-btn";
    plateBtn.style.width = "auto";
    const pill = document.createElement("span");
    pill.className = "plate-pill";
    pill.textContent = v.plate;
    plateBtn.appendChild(pill);
    plateBtn.addEventListener("click", () => openVehicleModal(v.id));

    plateTop.append(plateBtn, createKindBadge(v.vehicleKind));
    plateWrap.appendChild(plateTop);
    if (v.note) {
      const noteEl = document.createElement("div");
      noteEl.className = "billing-note-sub";
      noteEl.textContent = v.note;
      plateWrap.appendChild(noteEl);
    }
    plateTd.appendChild(plateWrap);

    // 2. Package
    const pkgTd = document.createElement("td");
    pkgTd.className = "billing-cell-pkg";
    pkgTd.appendChild(createPackageBadge(ev.pkg));
    const pkgDetail = document.createElement("div");
    pkgDetail.className = "billing-note-sub";
    const detailParts = [];
    if (ev.isCustomPrice) detailParts.push("ราคาเฉพาะคัน");
    if (ev.pkg === "monthly" && v.monthlyCutoffOverride) {
      detailParts.push(`ตัดรอบวันที่ ${v.monthlyCutoffOverride}`);
    }
    if (ev.pkg === "weekly" && ev.priorUnpaid.length > 0) {
      detailParts.push(`ค้างรอบก่อน ${ev.priorUnpaid.length} รอบ`);
    }
    pkgDetail.textContent = detailParts.join(" • ") || `${formatBaht(ev.unitRate)}/${getPackageMeta(ev.pkg).shortLabel}`;
    pkgTd.appendChild(pkgDetail);

    // 3. Cycle / Days parked
    const cycleTd = document.createElement("td");
    cycleTd.className = "billing-cell-cycle";
    const cycleMain = document.createElement("div");
    cycleMain.style.fontWeight = "600";
    const cycleSub = document.createElement("div");
    cycleSub.className = "billing-note-sub";
    if (ev.pkg === "daily") {
      cycleMain.textContent = `มาจอด ${ev.parkedDays.length} วัน`;
      cycleSub.textContent = `จ่ายแล้ว ${ev.paidDays.length} วัน • ค้าง ${ev.unpaidDays.length} วัน`;
    } else if (ev.pkg === "weekly") {
      cycleMain.textContent = formatThaiRangeShort(ev.cycle.periodStart, ev.cycle.periodEnd);
      const leftTxt = ev.daysLeft > 0 ? `เหลือ ${ev.daysLeft} วัน` : "ครบกำหนดรอบแล้ว";
      cycleSub.textContent = `${leftTxt} • มาจอด ${ev.parkedDays.length} วัน`;
    } else {
      cycleMain.textContent = formatThaiRangeShort(ev.cycle.periodStart, ev.cycle.periodEnd);
      cycleSub.textContent = `มาจอดในรอบนี้ ${ev.parkedDays.length} วัน`;
    }
    cycleTd.append(cycleMain, cycleSub);

    // 4. Amount
    const amountTd = document.createElement("td");
    amountTd.className = "billing-cell-amount";
    const amtMain = document.createElement("div");
    amtMain.className = "billing-amount-main";
    amtMain.textContent = formatBaht(ev.totalAmount);
    amountTd.appendChild(amtMain);
    if (ev.pkg === "daily") {
      const amtSub = document.createElement("div");
      amtSub.className = "billing-amount-sub";
      amtSub.textContent = `${formatBaht(ev.unitRate)} × ${ev.parkedDays.length} วัน`;
      amountTd.appendChild(amtSub);
    }

    // 5. Status
    const statusTd = document.createElement("td");
    statusTd.className = "billing-cell-status";
    const statusBadge = document.createElement("span");
    if (ev.status === "paid") {
      statusBadge.className = "badge badge-paid";
      statusBadge.textContent = "✓ จ่ายแล้ว";
      statusTd.appendChild(statusBadge);
      if (ev.payment?.paidAt) {
        const paidAtDiv = document.createElement("div");
        paidAtDiv.className = "billing-note-sub";
        const noteTag = ev.payment.note ? ` • ${ev.payment.note}` : "";
        paidAtDiv.textContent = `เมื่อ ${formatThaiShortDate(ev.payment.paidAt)}${noteTag}`;
        statusTd.appendChild(paidAtDiv);
      }
    } else {
      statusBadge.className = "badge badge-unpaid";
      statusBadge.textContent = `⏳ ค้าง ${formatBaht(ev.unpaidAmount)}`;
      statusTd.appendChild(statusBadge);
      if (ev.pkg === "daily" && ev.paidAmount > 0) {
        const partDiv = document.createElement("div");
        partDiv.className = "billing-note-sub";
        partDiv.textContent = `จ่ายแล้ว ${formatBaht(ev.paidAmount)}`;
        statusTd.appendChild(partDiv);
      }
    }

    // 6. Actions
    const actTd = document.createElement("td");
    actTd.className = "billing-cell-actions";
    const actWrap = document.createElement("div");
    actWrap.className = "billing-actions-cell";

    if (ev.unpaidEntries.length > 0) {
      const payBtn = document.createElement("button");
      payBtn.type = "button";
      payBtn.className = "btn btn-success btn-mini";
      payBtn.textContent =
        ev.pkg === "daily" && ev.unpaidDays.length > 1
          ? `✓ รับทั้งหมด ${formatBaht(ev.unpaidAmount)}`
          : `✓ รับเงิน ${formatBaht(ev.unpaidAmount)}`;
      payBtn.addEventListener("click", () => openPaymentModal(v.id, ev.unpaidEntries));
      actWrap.appendChild(payBtn);
    }

    if (ev.paidKeys.length > 0) {
      const unpayBtn = document.createElement("button");
      unpayBtn.type = "button";
      unpayBtn.className = "btn btn-ghost btn-mini";
      unpayBtn.textContent = "ยกเลิกจ่าย";
      unpayBtn.addEventListener("click", () => unmarkPeriodsPaid(v.id, ev.paidKeys));
      actWrap.appendChild(unpayBtn);
    }

    if (ev.pkg === "weekly") {
      const renewBtn = document.createElement("button");
      renewBtn.type = "button";
      renewBtn.className = "btn btn-mini";
      renewBtn.title = "ตั้งวันเริ่มรอบรายสัปดาห์ 7 วันใหม่เป็นวันที่กำลังเช็ก";
      renewBtn.textContent = "เริ่มรอบใหม่วันนี้";
      renewBtn.addEventListener("click", () => renewWeeklyFromDate(v.id, state.activeDate));
      actWrap.appendChild(renewBtn);
    }

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-ghost btn-mini";
    editBtn.textContent = "ตั้งค่ารถ";
    editBtn.addEventListener("click", () => openVehicleModal(v.id));
    actWrap.appendChild(editBtn);

    actTd.appendChild(actWrap);
    tr.append(plateTd, pkgTd, cycleTd, amountTd, statusTd, actTd);
    els.billingBody.appendChild(tr);
  });
}

function populateCutoffDaySelect(selectEl, includeGlobalOption) {
  selectEl.innerHTML = "";
  if (includeGlobalOption) {
    const globalOpt = document.createElement("option");
    globalOpt.value = "";
    globalOpt.textContent = `ใช้ค่ากลางของระบบ (วันที่ ${state.billingSettings.monthlyCutoffDay})`;
    selectEl.appendChild(globalOpt);
  }
  for (let d = 1; d <= 31; d++) {
    const opt = document.createElement("option");
    opt.value = String(d);
    opt.textContent = d === 31 ? "วันที่ 31 (สิ้นเดือน)" : `วันที่ ${d} ของทุกเดือน`;
    selectEl.appendChild(opt);
  }
}

function renderModalBillingSummary(v) {
  const pkg = els.editPackageInput.value;
  const kind = els.editKindInput.value;
  const customRaw = els.editCustomPriceInput.value.trim();
  const customPrice = customRaw === "" ? null : Math.max(0, Number(customRaw) || 0);
  const startDate = els.editPackageStartInput.value || v.packageStartDate || v.firstSeen || getTodayISO();
  const cutoffOverride = els.editCutoffOverrideInput.value
    ? Number.parseInt(els.editCutoffOverrideInput.value, 10)
    : null;

  els.editCutoffOverrideWrap.style.opacity = pkg === "monthly" ? "1" : "0.55";
  const defaultRate = getDefaultRate(kind, pkg);
  els.editCustomPriceInput.placeholder = `ใช้ราคาตั้งต้น (${formatBaht(defaultRate)})`;

  const previewVehicle = {
    ...v,
    vehicleKind: kind,
    billingPackage: pkg,
    customPrice,
    packageStartDate: startDate,
    monthlyCutoffOverride: cutoffOverride,
  };
  const dateEval = evaluateVehicleBillingOnDate(previewVehicle, state.activeDate);

  els.modalBillingSummary.innerHTML = "";
  const textDiv = document.createElement("div");
  if (pkg === "monthly") {
    textDiv.innerHTML = `<strong>รอบรายเดือนปัจจุบัน:</strong> ${formatThaiRangeShort(
      dateEval.cycle.periodStart,
      dateEval.cycle.periodEnd
    )} • <strong>${formatBaht(dateEval.unitRate)}</strong> (${
      dateEval.status === "paid" ? "✓ จ่ายแล้ว" : "⏳ ค้างชำระ"
    })`;
  } else if (pkg === "weekly") {
    textDiv.innerHTML = `<strong>รอบ 7 วันปัจจุบัน:</strong> ${formatThaiRangeShort(
      dateEval.cycle.periodStart,
      dateEval.cycle.periodEnd
    )} • <strong>${formatBaht(dateEval.unitRate)}</strong> (${
      dateEval.status === "paid" ? "✓ จ่ายแล้ว" : "⏳ ค้างชำระ"
    })`;
  } else {
    textDiv.innerHTML = `<strong>รายวัน (${formatThaiShortDate(
      state.activeDate
    )}):</strong> <strong>${formatBaht(dateEval.unitRate)}/วัน</strong> • ${
      dateEval.status === "paid"
        ? "✓ จ่ายแล้ววันนี้"
        : dateEval.status === "unpaid"
          ? "⏳ ค้างชำระวันนี้"
          : "ยังไม่ได้ติ๊กมาจอดวันนี้"
    }`;
  }
  els.modalBillingSummary.appendChild(textDiv);

  if (dateEval.status === "unpaid" && dateEval.unpaidEntries.length > 0) {
    const payBtn = document.createElement("button");
    payBtn.type = "button";
    payBtn.className = "btn btn-success btn-mini";
    payBtn.textContent = `✓ บันทึกจ่าย ${formatBaht(dateEval.unpaidAmount)}`;
    payBtn.addEventListener("click", () => {
      v.vehicleKind = kind;
      v.billingPackage = pkg;
      v.customPrice = customPrice;
      v.packageStartDate = startDate;
      v.monthlyCutoffOverride = cutoffOverride;
      openPaymentModal(v.id, dateEval.unpaidEntries, "", () => {
        renderModalBillingSummary(v);
        renderModalPaymentHistory(v);
      });
    });
    els.modalBillingSummary.appendChild(payBtn);
  }
}

function renderModalPaymentHistory(v) {
  const payments = Array.isArray(v.payments) ? v.payments : [];
  els.modalPaymentCount.textContent = String(payments.length);
  els.modalPaymentList.innerHTML = "";

  if (payments.length === 0) {
    els.modalPaymentList.textContent = "ยังไม่มีประวัติการรับเงิน";
    return;
  }

  [...payments]
    .reverse()
    .forEach((p) => {
      const item = document.createElement("div");
      item.className = "payment-history-item";
      const info = document.createElement("span");
      const pkgLabel = getPackageMeta(p.packageType).label;
      const noteTxt = p.note ? ` (${p.note})` : "";
      info.textContent = `${pkgLabel} (${formatThaiRangeShort(
        p.periodStart,
        p.periodEnd
      )}) — ${formatBaht(p.amount)}${noteTxt} • จ่ายเมื่อ ${formatThaiShortDate(p.paidAt)}`;

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-ghost btn-mini";
      delBtn.textContent = "ลบ";
      delBtn.addEventListener("click", async () => {
        const deleted = await unmarkPeriodsPaid(v.id, [p.periodKey]);
        if (deleted) {
          renderModalBillingSummary(v);
          renderModalPaymentHistory(v);
        }
      });

      item.append(info, delBtn);
      els.modalPaymentList.appendChild(item);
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
  els.editPackageInput.value = v.billingPackage || "daily";
  els.editCustomPriceInput.value =
    v.customPrice !== null && v.customPrice !== undefined ? String(v.customPrice) : "";
  els.editPackageStartInput.value = v.packageStartDate || v.firstSeen || getTodayISO();
  populateCutoffDaySelect(els.editCutoffOverrideInput, true);
  els.editCutoffOverrideInput.value = v.monthlyCutoffOverride
    ? String(v.monthlyCutoffOverride)
    : "";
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
        const st = getDayShiftState(v, iso);
        const shiftSuffix =
          st === "both" ? " (ช+ย)" : st === "morning" ? " (ช)" : st === "evening" ? " (ย)" : "";
        chip.textContent = `${formatThaiShortDate(iso)}${shiftSuffix}`;
        els.modalHistoryList.appendChild(chip);
      });
  }

  renderModalBillingSummary(v);
  renderModalPaymentHistory(v);
  els.vehicleModal.showModal();
}

function updateCutoffPreview(cutoffDay) {
  const safeDay = Math.max(1, Math.min(31, Number.parseInt(cutoffDay, 10) || 1));
  const cycle = getMonthlyCycleForDate(state.activeDate, safeDay);
  els.settingCutoffPreview.textContent = `ตัวอย่างรอบบิลปัจจุบัน (อ้างอิง ${formatThaiShortDate(
    state.activeDate
  )}): ${formatThaiRangeShort(cycle.periodStart, cycle.periodEnd)}`;
  els.cutoffPresetBtns.forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.day) === safeDay);
  });
}

function renderSettingsRatesTable(ratesObj) {
  els.settingsRatesBody.innerHTML = "";
  VEHICLE_KINDS.forEach((k) => {
    const tr = document.createElement("tr");
    const kindTd = document.createElement("td");
    kindTd.style.fontWeight = "700";
    kindTd.textContent = `${k.icon} ${k.label}`;
    tr.appendChild(kindTd);

    const pkgCols = [
      { key: "daily", label: "รายวัน" },
      { key: "weekly", label: "รายสัปดาห์" },
      { key: "monthly", label: "รายเดือน" },
    ];
    pkgCols.forEach(({ key: pkgKey, label: pkgLabel }) => {
      const td = document.createElement("td");
      td.dataset.pkgLabel = pkgLabel;
      const input = document.createElement("input");
      input.type = "number";
      input.inputMode = "numeric";
      input.min = "0";
      input.max = "1000000";
      input.step = "1";
      input.required = true;
      input.dataset.kind = k.key;
      input.dataset.pkg = pkgKey;
      input.value = String(ratesObj[k.key]?.[pkgKey] ?? 0);
      td.appendChild(input);
      tr.appendChild(td);
    });

    els.settingsRatesBody.appendChild(tr);
  });
}

function openSettingsModal() {
  populateCutoffDaySelect(els.settingCutoffDaySelect, false);
  const cutoff = state.billingSettings.monthlyCutoffDay || 1;
  els.settingCutoffDaySelect.value = String(cutoff);
  updateCutoffPreview(cutoff);
  renderSettingsRatesTable(state.billingSettings.rates);
  els.settingsModal.showModal();
}

const DEMO_SAMPLE_PLATES = new Set([
  "กข1234กทม",
  "บษ8899นนทบุรี",
  "1กก4567กทม",
  "7กท9090กทม",
  "1กข234กทม",
  "ขง567นนทบุรี",
  "ก4567กทม",
  "สามล้อป้าแดง",
  "เวฟดำไม่มีป้าย",
]);

function isDemoVehicle(v) {
  return String(v.id || "").startsWith("demo_") || DEMO_SAMPLE_PLATES.has(normalizePlate(v.plate));
}

function getDemoVehiclesInState() {
  return state.vehicles.filter(isDemoVehicle);
}

function renderDemoControls() {
  const demoList = getDemoVehiclesInState();
  const hasDemo = demoList.length > 0;

  if (hasDemo) {
    els.btnDemo.textContent = `↩️ ล้างข้อมูลตัวอย่าง (${demoList.length})`;
    els.btnDemo.title = "ลบเฉพาะข้อมูลตัวอย่างออก (ข้อมูลจริงของคุณจะยังอยู่ครบ)";
    els.btnDemo.classList.remove("btn-ghost");
    els.btnDemo.classList.add("btn-demo-active");
    els.demoBannerText.textContent = `🧪 กำลังแสดงข้อมูลตัวอย่าง ${demoList.length} คัน — กดล้างข้อมูลเพื่อย้อนกลับได้ตลอด (ไม่กระทบรถจริงที่คุณเพิ่มเอง)`;
    els.demoBanner.hidden = false;
  } else {
    els.btnDemo.textContent = "ลองใส่ข้อมูลตัวอย่าง";
    els.btnDemo.title = "เติมข้อมูลตัวอย่างไว้ลองกดเล่น (กดล้างออกทีหลังได้)";
    els.btnDemo.classList.add("btn-ghost");
    els.btnDemo.classList.remove("btn-demo-active");
    els.demoBanner.hidden = true;
  }
}

function clearDemoData() {
  const demoVehicles = getDemoVehiclesInState();
  if (demoVehicles.length === 0) {
    showToast("ไม่มีข้อมูลตัวอย่างให้ล้างครับ");
    return;
  }

  const demoIds = demoVehicles.map((v) => v.id);
  const demoIdSet = new Set(demoIds);
  state.vehicles = state.vehicles.filter((v) => !demoIdSet.has(v.id));
  saveState();

  if (state.cloudUser && cloudApi) {
    cloudApi.deleteVehiclesBatchFromCloud(state.cloudUser.uid, demoIds).catch((err) => {
      console.error("Failed to delete demo vehicles from cloud:", err);
      showToast("⚠️ ลบข้อมูลตัวอย่างบนคลาวด์ไม่สำเร็จ กรุณาลองใหม่");
    });
  }

  renderAll();
  showToast(`↩️ ล้างข้อมูลตัวอย่าง ${demoIds.length} คันเรียบร้อย`);
}

function loadDemoData() {
  const base = new Date(state.activeDate + "T00:00:00");
  const d0 = toISODate(base);
  const d1 = addDaysISO(d0, -1);
  const d2 = addDaysISO(d0, -2);
  const d3 = addDaysISO(d0, -4);
  const monthlyCycle = getMonthlyCycleForDate(d0, state.billingSettings.monthlyCutoffDay);

  const samples = [
    {
      id: "demo_1",
      plate: "กข 1234 กทม",
      vehicleKind: "car",
      type: "regular",
      billingPackage: "monthly",
      packageStartDate: monthlyCycle.periodStart,
      note: "เก๋งขาว คุณสมชาย",
      firstSeen: d3,
      dates: [d3, d2, d1, d0],
      morningDates: [d2, d1, d0],
      eveningDates: [d1, d0],
      payments: [
        {
          periodKey: monthlyCycle.periodKey,
          packageType: "monthly",
          periodStart: monthlyCycle.periodStart,
          periodEnd: monthlyCycle.periodEnd,
          amount: getDefaultRate("car", "monthly"),
          paidAt: d1,
          note: "โอนแล้ว",
        },
      ],
    },
    {
      id: "demo_2",
      plate: "บษ 8899 นนทบุรี",
      vehicleKind: "car",
      type: "regular",
      billingPackage: "monthly",
      packageStartDate: monthlyCycle.periodStart,
      note: "กระบะดำ ร้านกาแฟ",
      firstSeen: d3,
      dates: [d3, d1, d0],
      morningDates: [d1, d0],
      eveningDates: [d1],
      payments: [],
    },
    {
      id: "demo_3",
      plate: "1กก 4567 กทม",
      vehicleKind: "car",
      type: "regular",
      billingPackage: "weekly",
      packageStartDate: d3,
      note: "SUV เทา พี่แอน",
      firstSeen: d3,
      dates: [d3, d2, d1],
      payments: [],
    },
    {
      id: "demo_4",
      plate: "7กท 9090 กทม",
      vehicleKind: "car",
      type: "new",
      billingPackage: "daily",
      packageStartDate: d0,
      note: "รถส่งของ (มาครั้งแรก)",
      firstSeen: d0,
      dates: [d0],
      morningDates: [],
      eveningDates: [d0],
      payments: [],
    },
    {
      id: "demo_5",
      plate: "1กข 234 กทม",
      vehicleKind: "motorcycle",
      type: "regular",
      billingPackage: "monthly",
      packageStartDate: monthlyCycle.periodStart,
      note: "เวฟแดง พี่บอย",
      firstSeen: d3,
      dates: [d3, d2, d0],
      morningDates: [d2, d0],
      eveningDates: [d0],
      payments: [],
    },
    {
      id: "demo_6",
      plate: "ขง 567 นนทบุรี",
      vehicleKind: "motorcycle",
      type: "new",
      billingPackage: "daily",
      packageStartDate: d0,
      note: "ไรเดอร์ส่งอาหาร",
      firstSeen: d0,
      dates: [d0],
      payments: [
        {
          periodKey: `daily:${d0}`,
          packageType: "daily",
          periodStart: d0,
          periodEnd: d0,
          amount: getDefaultRate("motorcycle", "daily"),
          paidAt: d0,
          note: "เงินสด",
        },
      ],
    },
    {
      id: "demo_7",
      plate: "ก-4567 กทม",
      vehicleKind: "red_plate",
      type: "new",
      billingPackage: "weekly",
      packageStartDate: d0,
      note: "รถใหม่ป้ายแดง คุณนิด",
      firstSeen: d0,
      dates: [d0],
      payments: [],
    },
    {
      id: "demo_8",
      plate: "สามล้อป้าแดง",
      vehicleKind: "tricycle",
      type: "regular",
      billingPackage: "monthly",
      customPrice: 450,
      packageStartDate: monthlyCycle.periodStart,
      note: "พ่วงข้างขายผลไม้ (ราคาพิเศษ)",
      firstSeen: d3,
      dates: [d3, d1, d0],
      payments: [],
    },
    {
      id: "demo_9",
      plate: "เวฟดำไม่มีป้าย",
      vehicleKind: "no_plate",
      type: "new",
      billingPackage: "daily",
      packageStartDate: d0,
      note: "จอดฝั่งข้างร้าน",
      firstSeen: d0,
      dates: [d0],
      payments: [],
    },
  ];

  const newlyAdded = [];
  samples.forEach((s) => {
    const exists = state.vehicles.some(
      (v) => v.id === s.id || normalizePlate(v.plate) === normalizePlate(s.plate)
    );
    if (!exists) {
      const rec = normalizeVehicleRecord({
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
      ? `เพิ่มรถตัวอย่าง ${newlyAdded.length} คันเรียบร้อย (กดปุ่มเดิมเพื่อล้างออกได้)`
      : "มีรถตัวอย่างอยู่ในสมุดครบแล้วครับ"
  );
}

function downloadCsvFile(filename, rows) {
  const csvContent = rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");

  // UTF-8 BOM for proper Thai rendering in Microsoft Excel
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportCsv() {
  if (state.vehicles.length === 0) {
    showToast("ยังไม่มีข้อมูลรถให้ส่งออกครับ");
    return;
  }

  const year = state.viewYear;
  const month = state.viewMonth;
  const daysInMonthCount = daysInMonth(year, month);
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthStart = `${monthPrefix}-01`;
  const monthEnd = `${monthPrefix}-${String(daysInMonthCount).padStart(2, "0")}`;
  const refForMonth =
    state.activeDate >= monthStart && state.activeDate <= monthEnd
      ? state.activeDate
      : monthEnd;

  const headers = ["ทะเบียนรถ", "ชนิดรถ", "แพ็คเกจ", "หมายเหตุ"];
  for (let day = 1; day <= daysInMonthCount; day++) {
    headers.push(`${day}/${month + 1}/${year + 543}`);
  }
  headers.push("รวมทั้งเดือน", "ยอดค่าจอด", "สถานะการจ่าย");

  const rows = [headers];

  state.vehicles.forEach((v) => {
    const ev = evaluateVehicleBilling(v, refForMonth, monthStart, monthEnd);
    const row = [
      v.plate,
      getVehicleKindMeta(v.vehicleKind).label,
      getPackageMeta(v.billingPackage).label,
      v.note || "",
    ];
    let sum = 0;
    for (let day = 1; day <= daysInMonthCount; day++) {
      const iso = `${monthPrefix}-${String(day).padStart(2, "0")}`;
      const st = getDayShiftState(v, iso);
      if (st !== "none") sum++;
      const cellMark =
        st === "both" ? "ช+ย" : st === "morning" ? "ช" : st === "evening" ? "ย" : st === "legacy" ? "✓" : "";
      row.push(cellMark);
    }
    row.push(
      String(sum),
      ev.applicable ? String(ev.totalAmount) : "0",
      !ev.applicable ? "-" : ev.status === "paid" ? "จ่ายแล้ว" : `ค้าง ${ev.unpaidAmount}`
    );
    rows.push(row);
  });

  downloadCsvFile(`parking-log-${monthPrefix}.csv`, rows);
  showToast("ดาวน์โหลดไฟล์ CSV เรียบร้อย เปิดใน Excel ได้เลย");
}

function exportBillingCsv() {
  const refIso = state.billingRefDate || state.activeDate;
  const summary = computeBillingSummary(getFilteredVehicles(), refIso);
  if (summary.rows.length === 0) {
    showToast("ยังไม่มีรายการค่าจอดในรอบนี้ให้ส่งออกครับ");
    return;
  }

  const headers = [
    "ทะเบียนรถ",
    "ชนิดรถ",
    "แพ็คเกจ",
    "รอบบิลเริ่มต้น",
    "รอบบิลสิ้นสุด",
    "มาจอด(วัน)",
    "ยอดรวม(บาท)",
    "จ่ายแล้ว(บาท)",
    "ค้างชำระ(บาท)",
    "สถานะ",
    "หมายเหตุ",
  ];
  const rows = [headers];

  summary.rows.forEach(({ vehicle: v, eval: ev }) => {
    rows.push([
      v.plate,
      getVehicleKindMeta(v.vehicleKind).label,
      getPackageMeta(ev.pkg).label,
      ev.cycle.periodStart,
      ev.cycle.periodEnd,
      String(ev.parkedDays.length),
      String(ev.totalAmount),
      String(ev.paidAmount),
      String(ev.unpaidAmount),
      ev.status === "paid" ? "จ่ายแล้ว" : "ค้างชำระ",
      v.note || "",
    ]);
  });

  downloadCsvFile(
    `parking-billing-${summary.globalCycle.periodStart}-to-${summary.globalCycle.periodEnd}.csv`,
    rows
  );
  showToast("ส่งออกรายงานค่าจอด CSV เรียบร้อย");
}

function backupJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    version: 2,
    billingSettings: state.billingSettings,
    vehicles: state.vehicles,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `parking-backup-${getTodayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("สำรองข้อมูลเป็นไฟล์ JSON แล้ว");
}

function restoreJson(file) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      if (!Array.isArray(parsed.vehicles)) {
        throw new Error("Invalid backup format");
      }
      const nextVehicles = parsed.vehicles.map(normalizeVehicleRecord);
      const existingPlateSet = new Set(state.vehicles.map((v) => v.plateNorm));
      const newVehicles = nextVehicles.filter((v) => !existingPlateSet.has(v.plateNorm));
      const dupCount = nextVehicles.length - newVehicles.length;

      const mode = await askImportMode({
        message: `ไฟล์มีรถทั้งหมด ${nextVehicles.length} คัน (คันใหม่ ${newVehicles.length} คัน, ซ้ำกับที่มีอยู่ ${dupCount} คัน) — ปัจจุบันในสมุดมี ${state.vehicles.length} คัน\nเลือกวิธีนำเข้าที่ต้องการ:`,
        newCount: newVehicles.length,
      });
      if (!mode) return;

      if (mode === "merge") {
        if (newVehicles.length === 0) {
          showToast("ไม่มีรถคันใหม่ให้ผสานเพิ่ม");
          return;
        }
        const existingIdSet = new Set(state.vehicles.map((v) => v.id));
        const toAdd = newVehicles.map((v) => {
          const id = existingIdSet.has(v.id) ? makeId() : v.id;
          existingIdSet.add(id);
          return { ...v, id };
        });
        state.vehicles = [...state.vehicles, ...toAdd];
        syncVehiclesBatch(toAdd);
        renderAll();
        showToast(
          `ผสานข้อมูลสำเร็จ เพิ่มรถใหม่ ${toAdd.length} คัน` +
            (dupCount > 0 ? ` (ข้ามที่ซ้ำ ${dupCount} คัน)` : "")
        );
        return;
      }

      const nextIds = new Set(nextVehicles.map((v) => v.id));
      const removedIds = state.vehicles
        .map((v) => v.id)
        .filter((id) => !nextIds.has(id));

      if (parsed.billingSettings) {
        syncBillingSettings(parsed.billingSettings);
      }
      state.vehicles = nextVehicles;
      state.recentCheckedVehicleId = null;
      syncVehiclesBatch(state.vehicles);
      if (state.cloudUser && cloudApi && removedIds.length > 0) {
        cloudApi.deleteVehiclesBatchFromCloud(state.cloudUser.uid, removedIds).catch((err) => {
          console.error("Failed to remove old cloud vehicles during restore:", err);
        });
      }
      renderAll();
      showToast(`ล้างข้อมูลเดิมและนำเข้าสำเร็จ (${state.vehicles.length} คัน)`);
    } catch {
      showToast("ไฟล์สำรองไม่ถูกต้อง กรุณาเลือกไฟล์ .json ที่ส่งออกจากแอปนี้");
    }
  };
  reader.readAsText(file);
}

function renderAll() {
  renderDemoControls();
  renderStats();
  renderInstantResult();
  renderRecentCheckinBar();
  renderMonthGrid();
  renderTodayCards();
  renderBillingView();
}

function switchMainTab(tabName) {
  state.activeTab = tabName;
  const tabs = [
    { name: "grid", btn: els.tabGrid, view: els.viewGrid },
    { name: "today", btn: els.tabToday, view: els.viewToday },
    { name: "billing", btn: els.tabBilling, view: els.viewBilling },
  ];
  tabs.forEach((t) => {
    const active = t.name === tabName;
    t.btn.classList.toggle("active", active);
    t.btn.setAttribute("aria-selected", active ? "true" : "false");
    t.view.hidden = !active;
  });
  els.monthNav.hidden = tabName !== "grid";
  if (tabName === "grid") {
    scrollActiveDayIntoView();
  }
}

function bindEvents() {
  els.activeDateInput.value = state.activeDate;
  syncShiftToggleUI();
  setQuickInputMode(state.inputMode, false);

  els.btnShiftMorning.addEventListener("click", () => setActiveShift("morning"));
  els.btnShiftEvening.addEventListener("click", () => setActiveShift("evening"));

  els.btnToggleTopbarTools.addEventListener("click", () => {
    const isOpen = els.topbarTools.classList.toggle("is-open");
    els.btnToggleTopbarTools.setAttribute("aria-expanded", isOpen ? "true" : "false");
  });

  const closeMobileMenu = () => {
    if (els.topbarTools.classList.contains("is-open")) {
      els.topbarTools.classList.remove("is-open");
      els.btnToggleTopbarTools.setAttribute("aria-expanded", "false");
    }
  };

  els.activeDateInput.addEventListener("change", () => {
    if (!els.activeDateInput.value) return;
    state.activeDate = els.activeDateInput.value;
    state.billingRefDate = state.activeDate;
    const [y, m] = state.activeDate.split("-").map(Number);
    state.viewYear = y;
    state.viewMonth = m - 1;
    state.pendingGridAutoScroll = true;
    renderAll();
  });

  els.btnJumpToday.addEventListener("click", () => {
    const today = getTodayISO();
    state.activeDate = today;
    state.billingRefDate = today;
    els.activeDateInput.value = today;
    const now = new Date();
    state.viewYear = now.getFullYear();
    state.viewMonth = now.getMonth();
    state.pendingGridAutoScroll = true;
    renderAll();
  });

  els.btnModeFull.addEventListener("click", () => setQuickInputMode("text", true));
  els.btnModeNumeric.addEventListener("click", () => setQuickInputMode("numeric", true));

  els.plateSearchInput.addEventListener("input", () => {
    state.searchQuery = els.plateSearchInput.value;
    state.duplicateWarning = null;
    if (!state.searchQuery.trim()) {
      state.quickNewKindOverride = null;
      state.quickNewPackageOverride = null;
    }
    renderAll();
  });

  els.plateSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      handleQuickEnter();
    }
  });

  els.btnQuickSubmit.addEventListener("click", () => {
    handleQuickEnter();
  });

  els.btnClearSearch.addEventListener("click", () => {
    els.plateSearchInput.value = "";
    state.searchQuery = "";
    state.quickNewKindOverride = null;
    state.quickNewPackageOverride = null;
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

  els.tabGrid.addEventListener("click", () => switchMainTab("grid"));
  els.tabToday.addEventListener("click", () => switchMainTab("today"));
  els.tabBilling.addEventListener("click", () => {
    switchMainTab("billing");
    renderBillingView();
  });

  const openBillingFromCard = () => {
    switchMainTab("billing");
    renderBillingView();
    els.viewBilling.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  els.statBillingCard.addEventListener("click", openBillingFromCard);
  els.statBillingCard.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openBillingFromCard();
    }
  });

  els.packageFilter.addEventListener("change", () => {
    state.filterPackage = els.packageFilter.value;
    renderAll();
  });

  els.typeFilter.addEventListener("change", () => {
    state.filterType = els.typeFilter.value;
    renderAll();
  });

  els.paymentStatusFilter.addEventListener("change", () => {
    state.filterPaymentStatus = els.paymentStatusFilter.value;
    renderBillingView();
  });

  els.btnPrevCycle.addEventListener("click", () => {
    const curCycle = getMonthlyCycleForDate(
      state.billingRefDate,
      state.billingSettings.monthlyCutoffDay
    );
    state.billingRefDate = addDaysISO(curCycle.periodStart, -1);
    renderStats();
    renderBillingView();
  });

  els.btnNextCycle.addEventListener("click", () => {
    const curCycle = getMonthlyCycleForDate(
      state.billingRefDate,
      state.billingSettings.monthlyCutoffDay
    );
    state.billingRefDate = addDaysISO(curCycle.periodEnd, 1);
    renderStats();
    renderBillingView();
  });

  els.btnCurrentCycle.addEventListener("click", () => {
    state.billingRefDate = state.activeDate;
    renderStats();
    renderBillingView();
  });

  els.btnPrevMonth.addEventListener("click", () => {
    state.viewMonth -= 1;
    if (state.viewMonth < 0) {
      state.viewMonth = 11;
      state.viewYear -= 1;
    }
    state.pendingGridAutoScroll = true;
    renderMonthGrid();
  });

  els.btnNextMonth.addEventListener("click", () => {
    state.viewMonth += 1;
    if (state.viewMonth > 11) {
      state.viewMonth = 0;
      state.viewYear += 1;
    }
    state.pendingGridAutoScroll = true;
    renderMonthGrid();
  });

  els.btnBillingSettings.addEventListener("click", () => {
    closeMobileMenu();
    openSettingsModal();
  });
  els.btnOpenSettingsInline.addEventListener("click", openSettingsModal);
  els.btnExportBillingCsv.addEventListener("click", exportBillingCsv);
  els.btnDemo.addEventListener("click", () => {
    closeMobileMenu();
    if (getDemoVehiclesInState().length > 0) {
      clearDemoData();
    } else {
      loadDemoData();
    }
  });
  els.btnEmptyLoadDemo.addEventListener("click", loadDemoData);
  els.btnClearDemoBanner.addEventListener("click", clearDemoData);
  els.btnExportCsv.addEventListener("click", () => {
    closeMobileMenu();
    exportCsv();
  });
  els.btnBackup.addEventListener("click", () => {
    closeMobileMenu();
    backupJson();
  });

  els.inputRestore.addEventListener("change", (e) => {
    closeMobileMenu();
    const file = e.target.files?.[0];
    if (file) {
      restoreJson(file);
      e.target.value = "";
    }
  });

  // Vehicle Modal events
  const closeModal = () => els.vehicleModal.close();
  els.btnCloseModal.addEventListener("click", closeModal);
  els.btnCancelModal.addEventListener("click", closeModal);

  const refreshModalBilling = () => {
    const v = state.vehicles.find((item) => item.id === state.editingVehicleId);
    if (v) renderModalBillingSummary(v);
  };
  [
    els.editKindInput,
    els.editPackageInput,
    els.editCustomPriceInput,
    els.editPackageStartInput,
    els.editCutoffOverrideInput,
  ].forEach((el) => {
    el.addEventListener("input", refreshModalBilling);
    el.addEventListener("change", refreshModalBilling);
  });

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

    const customRaw = els.editCustomPriceInput.value.trim();
    const customPrice =
      customRaw === ""
        ? null
        : Math.min(1000000, Math.max(0, Math.round(Number(customRaw) || 0)));
    const cutoffRaw = els.editCutoffOverrideInput.value;
    const cutoffOverride = cutoffRaw ? Number.parseInt(cutoffRaw, 10) : null;

    v.plate = nextPlate;
    v.vehicleKind = normalizeVehicleKind(els.editKindInput.value, nextPlate);
    v.type = els.editTypeInput.value === "regular" ? "regular" : "new";
    v.billingPackage = BILLING_PACKAGE_MAP[els.editPackageInput.value]
      ? els.editPackageInput.value
      : "daily";
    v.customPrice = customPrice;
    v.packageStartDate = isValidIsoDate(els.editPackageStartInput.value)
      ? els.editPackageStartInput.value
      : v.firstSeen || getTodayISO();
    v.monthlyCutoffOverride =
      cutoffOverride && cutoffOverride >= 1 && cutoffOverride <= 31 ? cutoffOverride : null;
    v.note = els.editNoteInput.value.trim().slice(0, 300);
    syncVehicleUpsert(v);
    closeModal();
    renderAll();
    showToast(`บันทึกข้อมูล ${v.plate} แล้ว`);
  });

  els.btnDeleteVehicle.addEventListener("click", async () => {
    const v = state.vehicles.find((item) => item.id === state.editingVehicleId);
    if (!v) return;
    const ok = await askConfirm({
      title: "ยืนยันการลบทะเบียนรถ",
      message: `ต้องการลบรถ "${v.plate}" ออกจากสมุดใช่ไหม? ประวัติวันจอด (${v.dates.length} วัน) และประวัติการรับเงินทั้งหมดของคันนี้จะถูกลบถาวร`,
      confirmText: "ลบรถคันนี้",
      danger: true,
    });
    if (!ok) return;

    state.vehicles = state.vehicles.filter((item) => item.id !== v.id);
    if (state.recentCheckedVehicleId === v.id) {
      state.recentCheckedVehicleId = null;
    }
    syncVehicleDelete(v.id);
    closeModal();
    renderAll();
    showToast(`ลบรถ ${v.plate} ออกจากสมุดแล้ว`);
  });

  // Payment Modal events
  const closePaymentModal = () => {
    pendingPaymentContext = null;
    els.paymentModal.close();
  };
  els.btnClosePayModal.addEventListener("click", closePaymentModal);
  els.btnCancelPayModal.addEventListener("click", closePaymentModal);

  els.payMethodChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const method = chip.dataset.method || "";
      setPaymentMethodChip(method);
      els.payNoteInput.value = method;
      if (method === "ฟรี/ยกเว้น") {
        els.payAmountInput.value = "0";
      } else if (pendingPaymentContext && Number(els.payAmountInput.value) === 0) {
        els.payAmountInput.value = String(pendingPaymentContext.defaultTotal);
      }
    });
  });

  els.paymentModalForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!pendingPaymentContext) return;
    const { vehicleId, entries, defaultTotal, onAfterPay } = pendingPaymentContext;
    const parsedAmount = Number(els.payAmountInput.value);
    const totalActual =
      Number.isFinite(parsedAmount) && parsedAmount >= 0
        ? Math.min(Math.round(parsedAmount), 1000000)
        : defaultTotal;
    const note = els.payNoteInput.value.trim().slice(0, 120);

    let adjustedEntries = entries;
    if (entries.length === 1) {
      adjustedEntries = [{ ...entries[0], amount: totalActual }];
    } else if (totalActual !== defaultTotal) {
      adjustedEntries = entries.map((entry, idx) => ({
        ...entry,
        amount: idx === 0 ? totalActual : 0,
      }));
    }

    markPeriodsPaid(vehicleId, adjustedEntries, note);
    const cb = onAfterPay;
    closePaymentModal();
    if (typeof cb === "function") cb();
  });

  // Confirm Modal events
  els.btnCloseConfirmModal.addEventListener("click", () => resolveConfirm(false));
  els.btnCancelConfirmModal.addEventListener("click", () => resolveConfirm(false));
  els.btnOkConfirmModal.addEventListener("click", () => resolveConfirm(true));
  els.confirmModal.addEventListener("cancel", (e) => {
    e.preventDefault();
    resolveConfirm(false);
  });

  // Import Mode Modal events
  els.btnCloseImportModeModal.addEventListener("click", () => resolveImportMode(null));
  els.btnCancelImportMode.addEventListener("click", () => resolveImportMode(null));
  els.btnImportMerge.addEventListener("click", () => resolveImportMode("merge"));
  els.btnImportReplace.addEventListener("click", () => resolveImportMode("replace"));
  els.importModeModal.addEventListener("cancel", (e) => {
    e.preventDefault();
    resolveImportMode(null);
  });

  // Billing Settings Modal events
  const closeSettingsModal = () => els.settingsModal.close();
  els.btnCloseSettingsModal.addEventListener("click", closeSettingsModal);
  els.btnCancelSettingsModal.addEventListener("click", closeSettingsModal);

  els.settingCutoffDaySelect.addEventListener("change", () => {
    updateCutoffPreview(els.settingCutoffDaySelect.value);
  });

  els.cutoffPresetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const day = btn.dataset.day;
      els.settingCutoffDaySelect.value = day;
      updateCutoffPreview(day);
    });
  });

  els.btnResetDefaultRates.addEventListener("click", () => {
    renderSettingsRatesTable(DEFAULT_BILLING_SETTINGS.rates);
    showToast("คืนค่าราคาแนะนำในตารางแล้ว (กดบันทึกเพื่อยืนยัน)");
  });

  els.settingsModalForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const nextSettings = normalizeBillingSettings(state.billingSettings);
    nextSettings.monthlyCutoffDay = Number.parseInt(els.settingCutoffDaySelect.value, 10) || 1;
    els.settingsRatesBody.querySelectorAll("input[data-kind][data-pkg]").forEach((inp) => {
      const kind = inp.dataset.kind;
      const pkg = inp.dataset.pkg;
      const val = Number(inp.value);
      if (nextSettings.rates[kind] && Number.isFinite(val) && val >= 0) {
        nextSettings.rates[kind][pkg] = Math.min(Math.round(val), 1000000);
      }
    });
    syncBillingSettings(nextSettings);
    closeSettingsModal();
    renderAll();
    showToast(
      `บันทึกราคาตั้งต้นและวันตัดรอบ (ทุกวันที่ ${nextSettings.monthlyCutoffDay}) แล้ว`
    );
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
        state.handledSettingsSnapshot = false;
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
      onBillingSettingsSnapshot: (docData, meta) => {
        if (docData) {
          state.billingSettings = normalizeBillingSettings(docData);
          saveState();
          renderAll();
        } else if (!meta.fromCache && !state.handledSettingsSnapshot && state.cloudUser) {
          state.handledSettingsSnapshot = true;
          cloudApi.saveBillingSettingsToCloud(state.cloudUser.uid, state.billingSettings).catch((err) => {
            console.warn("Initial billing settings sync failed:", err);
          });
        }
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
            const realLocal = state.preAuthLocalVehicles.filter((v) => !isDemoVehicle(v));
            if (realLocal.length > 0) {
              cloudApi
                .saveVehiclesBatchToCloud(state.cloudUser.uid, realLocal)
                .then(() => {
                  showToast(`☁️ อัปโหลดข้อมูลเดิม ${realLocal.length} คันขึ้นคลาวด์แล้ว!`);
                })
                .catch((err) => {
                  console.error("Auto-migration error:", err);
                  showToast("⚠️ อัปโหลดข้อมูลเดิมขึ้นคลาวด์ไม่สำเร็จ");
                });
              renderCloudStatus();
              return;
            }
          }

          if (normalized.length > 0 && lastUid !== state.cloudUser.uid && state.preAuthLocalVehicles.length > 0) {
            const cloudNorms = new Set(normalized.map((v) => normalizePlate(v.plate)));
            const localOnly = state.preAuthLocalVehicles.filter(
              (lv) => !isDemoVehicle(lv) && !cloudNorms.has(normalizePlate(lv.plate))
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
