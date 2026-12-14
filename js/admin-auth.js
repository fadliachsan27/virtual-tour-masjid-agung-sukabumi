import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { initializeAuth, browserSessionPersistence, indexedDBLocalPersistence }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDocFromServer }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "../firebase-config.js";

export { signInWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const app = initializeApp(firebaseConfig);
export const auth = initializeAuth(app, {
  persistence: [browserSessionPersistence, indexedDBLocalPersistence]
});
export const db = getFirestore(app);

try {
  for (const key of ['adminLoggedIn', 'admin_user', 'admin_pass']) {
    window.localStorage.removeItem(key);
  }
} catch {
  // Storage can be restricted by browser settings.
}

export function adminRole(user) {
  return doc(db, 'admin_roles', user.uid);
}

export async function hasAdminAccess(user) {
  const snapshot = await getDocFromServer(adminRole(user));
  return snapshot.data()?.active === true;
}
