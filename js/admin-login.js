const form = document.getElementById('loginForm');
const fields = document.getElementById('loginFields');
const username = document.getElementById('username');
const password = document.getElementById('password');
const button = document.getElementById('btnLogin');
const status = document.getElementById('loginErr');
const retryLink = document.getElementById('loginRetry');
const adminUsername = 'prmaSukabumi';
const normalizedAdminUsername = adminUsername.toLowerCase();
const adminEmail = normalizedAdminUsername + '@prmakotasukabumi.com';
const invalidLogin = 'Username atau password salah, atau akun tidak memiliki akses admin.';

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (fields.disabled) return;

  const enteredUsername = username.value.trim().toLowerCase();
  if (enteredUsername === adminEmail) {
    username.value = adminUsername;
    status.textContent = 'Username sudah diisi. Klik Masuk untuk melanjutkan.';
    return;
  }
  if (enteredUsername !== normalizedAdminUsername) {
    status.textContent = invalidLogin;
    return;
  }

  fields.disabled = true;
  button.textContent = 'Memeriksa…';
  status.textContent = '';
  const timeout = window.setTimeout(() => {
    status.textContent = 'Layanan login lambat merespons. Cek koneksi atau muat ulang halaman.';
    retryLink.hidden = false;
  }, 12000);
  let firebase;
  let signedIn = false;
  try {
    firebase = await import('./admin-auth.js?v=5');
    const { auth, hasAdminAccess, signInWithEmailAndPassword, signOut } = firebase;
    const { user } = await signInWithEmailAndPassword(auth, adminEmail, password.value);
    signedIn = true;
    if (!await hasAdminAccess(user)) {
      await signOut(auth);
      status.textContent = 'Password diterima, tetapi akun ini belum memiliki izin admin aktif.';
      return;
    }
    window.location.replace('index.html?from=login&v=5');
  } catch (error) {
    if (!firebase) {
      status.textContent = 'Layanan login gagal dimuat. Muat ulang halaman untuk mencoba lagi.';
    } else if (signedIn) {
      await firebase.signOut(firebase.auth).catch(() => {});
      status.textContent = 'Izin admin gagal diperiksa. Periksa koneksi atau aturan Firestore.';
    } else if (error.code === 'auth/too-many-requests') {
      status.textContent = 'Terlalu banyak percobaan masuk. Coba lagi nanti.';
    } else if (['auth/network-request-failed', 'auth/operation-not-allowed'].includes(error.code)) {
      status.textContent = 'Layanan login belum dapat diakses. Coba lagi nanti.';
    } else {
      status.textContent = invalidLogin;
    }
  } finally {
    window.clearTimeout(timeout);
    retryLink.hidden = true;
    password.value = '';
    fields.disabled = false;
    button.textContent = 'Masuk';
  }
});

status.removeAttribute('data-admin-loading');
status.textContent = '';
fields.disabled = false;
