import { signInWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth, hasAdminAccess } from "./admin-auth.js";

const form = document.getElementById('loginForm');
const fields = document.getElementById('loginFields');
const username = document.getElementById('username');
const password = document.getElementById('password');
const button = document.getElementById('btnLogin');
const status = document.getElementById('loginErr');
const adminUsername = 'prmasukabumi';
const adminEmail = adminUsername + '@prmakotasukabumi.com';
const invalidLogin = 'Username atau password salah, atau akun tidak memiliki akses admin.';

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (fields.disabled) return;

  if (username.value.trim().toLowerCase() !== adminUsername) {
    status.textContent = invalidLogin;
    return;
  }

  fields.disabled = true;
  button.textContent = 'Memeriksa…';
  status.textContent = '';
  try {
    const { user } = await signInWithEmailAndPassword(auth, adminEmail, password.value);
    if (!await hasAdminAccess(user)) {
      await signOut(auth);
      status.textContent = invalidLogin;
      return;
    }
    window.location.replace('index.html');
  } catch (error) {
    if (auth.currentUser) await signOut(auth).catch(() => {});
    if (error.code === 'auth/too-many-requests') {
      status.textContent = 'Terlalu banyak percobaan masuk. Coba lagi nanti.';
    } else if (['auth/network-request-failed', 'unavailable', 'permission-denied', 'auth/operation-not-allowed'].includes(error.code)) {
      status.textContent = 'Layanan login belum dapat diakses. Coba lagi nanti.';
    } else {
      status.textContent = invalidLogin;
    }
  } finally {
    password.value = '';
    fields.disabled = false;
    button.textContent = 'Masuk';
  }
});

async function restoreAdminSession() {
  try {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (user && await hasAdminAccess(user) && auth.currentUser === user) {
      window.location.replace('index.html');
      return;
    }
    if (auth.currentUser) await signOut(auth);
    status.textContent = '';
  } catch {
    if (auth.currentUser) await signOut(auth).catch(() => {});
    status.textContent = 'Layanan login belum dapat diakses. Coba lagi nanti.';
  }
  fields.disabled = false;
}

restoreAdminSession();
