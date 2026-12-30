import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAseAjhNx9a6hq_BiLA30riyfXW06yoP64",
  authDomain: "parking-check-log.firebaseapp.com",
  projectId: "parking-check-log",
  storageBucket: "parking-check-log.firebasestorage.app",
  messagingSenderId: "600216325428",
  appId: "1:600216325428:web:8d910c872ecbdae9926961",
  measurementId: "G-N68G01NVWV",
};

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);

let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });
} catch {
  db = getFirestore(app);
}

let unsubscribeVehicles = null;
let unsubscribeBillingSettings = null;

const VALID_KINDS = ["car", "motorcycle", "red_plate", "tricycle", "no_plate"];
const VALID_PACKAGES = ["daily", "weekly", "monthly"];

function todayFallbackISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isIsoDate(val) {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function sanitizeNumber(val, fallback, max = 1000000) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(num, max);
}

function sanitizePaymentEntry(p) {
  if (!p || typeof p !== "object") return null;
  const periodKey = String(p.periodKey || "").trim().slice(0, 60);
  if (!periodKey) return null;
  const packageType = VALID_PACKAGES.includes(p.packageType) ? p.packageType : "daily";
  const fallbackDate = todayFallbackISO();
  return {
    periodKey,
    packageType,
    periodStart: isIsoDate(p.periodStart) ? p.periodStart : fallbackDate,
    periodEnd: isIsoDate(p.periodEnd) ? p.periodEnd : fallbackDate,
    amount: sanitizeNumber(p.amount, 0),
    paidAt: isIsoDate(p.paidAt) ? p.paidAt : fallbackDate,
    note: String(p.note || "").trim().slice(0, 120),
  };
}

function toFirestoreVehiclePayload(v) {
  const plate = String(v.plate || "").trim().slice(0, 80);
  const plateNorm = (v.plateNorm || plate.replace(/[\s\-·.]+/g, "").toLowerCase()).trim().slice(0, 80);
  const validMorningDates = Array.isArray(v.morningDates)
    ? [...new Set(v.morningDates.filter((d) => isIsoDate(d)))].sort().slice(0, 2000)
    : [];
  const validEveningDates = Array.isArray(v.eveningDates)
    ? [...new Set(v.eveningDates.filter((d) => isIsoDate(d)))].sort().slice(0, 2000)
    : [];
  const rawDates = Array.isArray(v.dates) ? v.dates.filter((d) => isIsoDate(d)) : [];
  const validDates = [...new Set([...rawDates, ...validMorningDates, ...validEveningDates])]
    .sort()
    .slice(0, 2000);
  const firstSeen = isIsoDate(v.firstSeen) ? v.firstSeen : todayFallbackISO();
  const packageStartDate = isIsoDate(v.packageStartDate) ? v.packageStartDate : firstSeen;
  const billingPackage = VALID_PACKAGES.includes(v.billingPackage)
    ? v.billingPackage
    : v.type === "regular"
      ? "monthly"
      : "daily";

  const customPrice =
    v.customPrice !== null && v.customPrice !== undefined && v.customPrice !== ""
      ? sanitizeNumber(v.customPrice, 0)
      : null;

  const parsedCutoff = Number.parseInt(v.monthlyCutoffOverride, 10);
  const monthlyCutoffOverride =
    Number.isInteger(parsedCutoff) && parsedCutoff >= 1 && parsedCutoff <= 31
      ? parsedCutoff
      : null;

  const payments = Array.isArray(v.payments)
    ? v.payments.map(sanitizePaymentEntry).filter(Boolean).slice(0, 1000)
    : [];

  return {
    id: String(v.id).slice(0, 100),
    plate,
    plateNorm: plateNorm || plate.toLowerCase(),
    vehicleKind: VALID_KINDS.includes(v.vehicleKind) ? v.vehicleKind : "car",
    type: v.type === "regular" ? "regular" : "new",
    note: String(v.note || "").trim().slice(0, 300),
    firstSeen,
    dates: validDates,
    morningDates: validMorningDates,
    eveningDates: validEveningDates,
    billingPackage,
    customPrice,
    monthlyCutoffOverride,
    packageStartDate,
    payments,
    updatedAt: serverTimestamp(),
  };
}

function toFirestoreBillingSettingsPayload(settings) {
  const cutoffRaw = Number.parseInt(settings?.monthlyCutoffDay, 10);
  const monthlyCutoffDay =
    Number.isInteger(cutoffRaw) && cutoffRaw >= 1 && cutoffRaw <= 31 ? cutoffRaw : 1;

  const defaultRates = {
    car: { daily: 50, weekly: 300, monthly: 1000 },
    motorcycle: { daily: 20, weekly: 100, monthly: 350 },
    red_plate: { daily: 50, weekly: 300, monthly: 1000 },
    tricycle: { daily: 30, weekly: 150, monthly: 500 },
    no_plate: { daily: 20, weekly: 100, monthly: 350 },
  };

  const rates = {};
  VALID_KINDS.forEach((kind) => {
    const src = settings?.rates?.[kind] || {};
    const def = defaultRates[kind];
    rates[kind] = {
      daily: sanitizeNumber(src.daily, def.daily),
      weekly: sanitizeNumber(src.weekly, def.weekly),
      monthly: sanitizeNumber(src.monthly, def.monthly),
    };
  });

  return {
    id: "billing",
    monthlyCutoffDay,
    rates,
    updatedAt: serverTimestamp(),
  };
}

export function initCloudSync({
  onAuthChange,
  onVehiclesSnapshot,
  onBillingSettingsSnapshot,
  onSyncError,
}) {
  onAuthStateChanged(auth, (user) => {
    if (unsubscribeVehicles) {
      unsubscribeVehicles();
      unsubscribeVehicles = null;
    }
    if (unsubscribeBillingSettings) {
      unsubscribeBillingSettings();
      unsubscribeBillingSettings = null;
    }

    onAuthChange(user || null);

    if (!user) return;

    const vehiclesCol = collection(db, "users", user.uid, "vehicles");
    unsubscribeVehicles = onSnapshot(
      vehiclesCol,
      { includeMetadataChanges: true },
      (snapshot) => {
        const docs = [];
        snapshot.forEach((docSnap) => {
          docs.push({ id: docSnap.id, ...docSnap.data() });
        });
        onVehiclesSnapshot(docs, {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          empty: snapshot.empty,
        });
      },
      (err) => {
        console.error("Firestore snapshot error:", err);
        if (onSyncError) onSyncError(err);
      }
    );

    const billingSettingsRef = doc(db, "users", user.uid, "settings", "billing");
    unsubscribeBillingSettings = onSnapshot(
      billingSettingsRef,
      { includeMetadataChanges: true },
      (docSnap) => {
        if (onBillingSettingsSnapshot) {
          onBillingSettingsSnapshot(docSnap.exists() ? docSnap.data() : null, {
            fromCache: docSnap.metadata.fromCache,
            hasPendingWrites: docSnap.metadata.hasPendingWrites,
          });
        }
      },
      (err) => {
        console.error("Firestore settings snapshot error:", err);
        if (onSyncError) onSyncError(err);
      }
    );
  });
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}

export async function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function registerWithEmail(email, password) {
  return createUserWithEmailAndPassword(auth, email, password);
}

export async function signOutCloud() {
  return signOut(auth);
}

export async function saveVehicleToCloud(uid, vehicle) {
  const payload = toFirestoreVehiclePayload(vehicle);
  const ref = doc(db, "users", uid, "vehicles", payload.id);
  await setDoc(ref, payload);
}

export async function saveVehiclesBatchToCloud(uid, vehicles) {
  if (!vehicles || vehicles.length === 0) return;
  const CHUNK = 450;
  for (let i = 0; i < vehicles.length; i += CHUNK) {
    const batch = writeBatch(db);
    vehicles.slice(i, i + CHUNK).forEach((v) => {
      const payload = toFirestoreVehiclePayload(v);
      const ref = doc(db, "users", uid, "vehicles", payload.id);
      batch.set(ref, payload);
    });
    await batch.commit();
  }
}

export async function deleteVehicleFromCloud(uid, vehicleId) {
  const ref = doc(db, "users", uid, "vehicles", String(vehicleId));
  await deleteDoc(ref);
}

export async function deleteVehiclesBatchFromCloud(uid, vehicleIds) {
  if (!vehicleIds || vehicleIds.length === 0) return;
  const CHUNK = 450;
  for (let i = 0; i < vehicleIds.length; i += CHUNK) {
    const batch = writeBatch(db);
    vehicleIds.slice(i, i + CHUNK).forEach((id) => {
      const ref = doc(db, "users", uid, "vehicles", String(id));
      batch.delete(ref);
    });
    await batch.commit();
  }
}

export async function saveBillingSettingsToCloud(uid, settings) {
  const payload = toFirestoreBillingSettingsPayload(settings);
  const ref = doc(db, "users", uid, "settings", "billing");
  await setDoc(ref, payload);
}
