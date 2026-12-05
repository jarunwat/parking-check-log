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

function todayFallbackISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toFirestoreVehiclePayload(v) {
  const plate = String(v.plate || "").trim().slice(0, 80);
  const plateNorm = (v.plateNorm || plate.replace(/\s+/g, "").toLowerCase()).trim().slice(0, 80);
  const validDates = Array.isArray(v.dates)
    ? [...new Set(v.dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().slice(0, 2000)
    : [];

  return {
    id: String(v.id).slice(0, 100),
    plate,
    plateNorm: plateNorm || plate.toLowerCase(),
    vehicleKind: v.vehicleKind,
    type: v.type === "regular" ? "regular" : "new",
    note: String(v.note || "").trim().slice(0, 300),
    firstSeen: /^\d{4}-\d{2}-\d{2}$/.test(v.firstSeen) ? v.firstSeen : todayFallbackISO(),
    dates: validDates,
    updatedAt: serverTimestamp(),
  };
}

export function initCloudSync({ onAuthChange, onVehiclesSnapshot, onSyncError }) {
  onAuthStateChanged(auth, (user) => {
    if (unsubscribeVehicles) {
      unsubscribeVehicles();
      unsubscribeVehicles = null;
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
