import { escapeHtml } from "./escape-html.js";
import { isPanoramaImage } from "./panorama-image.js";
import {
  doc, getDoc, onSnapshot, setDoc, deleteDoc,
  collection, getDocs, addDoc, updateDoc,
  query, orderBy, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { onAuthStateChanged, sendPasswordResetEmail, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth, db, adminRole, hasAdminAccess } from "./admin-auth.js?v=5";

const sessionStatus = document.querySelector('[data-admin-loading]');

function showSessionProblem(message) {
  document.body.classList.add('auth-pending');
  sessionStatus.removeAttribute('data-admin-loading');
  sessionStatus.textContent = message;
}

async function verifyDashboardSession() {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    if (new URLSearchParams(window.location.search).get('from') === 'login') {
      showSessionProblem('Sesi dari halaman login tidak tersedia. Izinkan penyimpanan situs di browser, lalu masuk kembali.');
    } else {
      window.location.replace('login.html');
    }
    return;
  }

  if (!await hasAdminAccess(user)) {
    showSessionProblem('Akun ini belum memiliki izin admin aktif.');
    await signOut(auth).catch(() => {});
    return;
  }
  if (auth.currentUser?.uid !== user.uid) {
    showSessionProblem('Sesi admin berubah saat pemeriksaan. Masuk kembali untuk melanjutkan.');
    return;
  }
  startDashboard(user);
}

verifyDashboardSession().catch(() => {
  showSessionProblem('Izin admin gagal diperiksa. Periksa koneksi atau aturan Firestore, lalu muat ulang halaman.');
});

function startDashboard(admin) {
onAuthStateChanged(auth, user => {
  if (user?.uid !== admin.uid) showSessionProblem('Sesi admin berakhir. Masuk kembali untuk melanjutkan.');
});

onSnapshot(adminRole(admin), { includeMetadataChanges: true }, snapshot => {
  if (!snapshot.metadata.fromCache && snapshot.data()?.active !== true) {
    showSessionProblem('Izin admin sudah tidak aktif.');
  }
}, () => showSessionProblem('Izin admin gagal dipantau. Muat ulang halaman untuk memeriksa kembali.'));

window.doLogout = async function () {
  try {
    await signOut(auth);
    document.body.classList.add('auth-pending');
    window.location.replace('login.html');
  } catch {
    showToast('Gagal keluar. Coba lagi.');
  }
};

// ============================================================
// PAGE SWITCHER
// ============================================================
function showPage(name, el) {
  document.querySelectorAll('[id^="page-"]').forEach(p => p.style.display = 'none');
  document.getElementById('page-' + name).style.display = 'block';
  document.querySelectorAll('.sidebar-nav a').forEach(a => a.classList.remove('active'));
  if (el) el.classList.add('active');

  if (name === 'panorama') initPanoPreview();
  if (name === 'galeri')   loadGaleri();
  if (name === 'pengurus') loadPengurus();
  if (name === 'imam')     loadImamMuadzin();
  if (name === 'quotes')   loadQuotes();
  if (name === 'info')     loadInfoForm();
  if (name === 'dashboard') updateDashboardStats();
  if (name === 'event')    loadEvents();
  if (name === 'articles') loadArticles();
  return false;
}
window.showPage = showPage;

// ============================================================
// EVENT MANAGEMENT
// ============================================================
let eventItems = [];
let editEventId = null;
let eventPendingBase64 = null;
let eventPendingType = null;

async function loadEvents() {
  try {
    const snap = await getDocs(query(collection(db, 'events'), orderBy('order', 'desc')));
    eventItems = [];
    snap.forEach(d => eventItems.push({ ...d.data(), id: d.id }));
    renderEventTable();
  } catch (e) { showToast('⚠ Gagal memuat event: ' + e.message); }
}

function formatIndonesianDate(dateStr) {
  if (!dateStr) return '-';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  try {
    const parts = dateStr.split('-');
    const date = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    if (isNaN(date.getTime())) return dateStr;
    const dayName = days[date.getDay()];
    const day = date.getDate();
    const monthName = months[date.getMonth()];
    const year = date.getFullYear();
    return `${dayName}, ${day} ${monthName} ${year}`;
  } catch (e) {
    return dateStr;
  }
}

function formatTimestamp(value) {
  if (!value) return '';
  let date;
  if (value?.toDate) date = value.toDate();
  else if (typeof value === 'object' && 'seconds' in value) date = new Date(value.seconds * 1000);
  else date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatAdminTitle(value, charsPerLine = 20) {
  const chars = Array.from(String(value || '-').trim());
  if (!chars.length) return '-';
  const lines = [];
  for (let i = 0; i < chars.length; i += charsPerLine) {
    lines.push(escapeHtml(chars.slice(i, i + charsPerLine).join('')));
  }
  return lines.join('<br>');
}

function renderEventTable() {
  const tbody = document.getElementById('eventAdminTableBody');
  if (!tbody) return;
  if (eventItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px">Belum ada data event.</td></tr>`;
    return;
  }
  tbody.innerHTML = '';
  eventItems.forEach((item, idx) => {
    const tr = document.createElement('tr');
    
    let mediaHtml = '';
    if (item.mediaBase64) {
      if (item.mediaType === 'video') {
        mediaHtml = `<video src="${escapeHtml(item.mediaBase64)}" style="width:100px;height:56px;object-fit:cover;border-radius:4px" preload="metadata"></video>`;
      } else {
        mediaHtml = `<img src="${escapeHtml(item.mediaBase64)}" style="width:100px;height:56px;object-fit:cover;border-radius:4px" alt="${escapeHtml(item.judul)}"/>`;
      }
    } else {
      mediaHtml = `<span style="font-size:24px">🕌</span>`;
    }
    
    tr.innerHTML = `
      <td>${mediaHtml}</td>
      <td class="admin-title-cell">${formatAdminTitle(item.judul)}</td>
      <td><span class="hari-badge">${escapeHtml(formatIndonesianDate(item.tanggal) || '-')}</span></td>
      <td style="color:var(--muted);max-width:250px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(item.deskripsi || '-')}</td>
      <td>
        <button class="btn-sm">✏️ Edit</button>
        <button class="btn-danger" style="margin-left:5px">🗑</button>
      </td>
    `;
    const [editButton, deleteButton] = tr.querySelectorAll('button');
    editButton.addEventListener('click', () => openEventModal(item.id));
    deleteButton.addEventListener('click', () => deleteEvent(item.id));
    tbody.appendChild(tr);
  });
}

function openEventModal(id) {
  editEventId = id || null;
  eventPendingBase64 = null;
  eventPendingType = 'image';

  document.getElementById('eventModalTitle').textContent = id ? 'Edit Event' : 'Tambah Event';
  document.getElementById('eventJudul').value = '';
  document.getElementById('eventTanggal').value = '';
  document.getElementById('eventDeskripsi').value = '';
  document.getElementById('eventMediaInput').value = '';
  document.getElementById('eventMediaPreview').innerHTML = `
    <span style="color:var(--muted)">Belum ada media dipilih</span>
    <span style="font-size:12px;color:var(--gold)">📁 Klik atau Drag & Drop file di sini</span>
  `;

  if (id) {
    const item = eventItems.find(e => e.id === id);
    if (item) {
      document.getElementById('eventJudul').value = item.judul || '';
      
      let dateVal = '';
      if (item.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(item.tanggal)) {
        dateVal = item.tanggal;
      }
      document.getElementById('eventTanggal').value = dateVal;
      
      document.getElementById('eventDeskripsi').value = item.deskripsi || '';
      if (item.mediaBase64) {
        eventPendingBase64 = item.mediaBase64;
        document.getElementById('eventMediaPreview').innerHTML = `
          <img src="${escapeHtml(item.mediaBase64)}" style="max-width:100%;max-height:100%;object-fit:contain"/>
          <div class="media-change-badge" onclick="event.stopPropagation(); document.getElementById('eventMediaInput').click()"><span style="margin-right:2px;">🔄</span> Ganti Foto</div>
        `;
      }
    }
  }
  document.getElementById('eventModal').classList.add('open');
}

async function previewEventMedia(file) {
  if (!file) return;
  if (file.size > 209715200) {
    showToast('⚠ Ukuran file melebihi 200MB! Pilih file yang lebih kecil atau kompres terlebih dahulu.');
    document.getElementById('eventMediaInput').value = '';
    return;
  }
  showToast('⏳ Memproses foto...', 5000);
  
  if (file.type.startsWith('image/')) {
    eventPendingType = 'image';
    eventPendingBase64 = await compressToBase64(file, 1000, 0.8);
    document.getElementById('eventMediaPreview').innerHTML = `
      <img src="${eventPendingBase64}" style="max-width:100%;max-height:100%;object-fit:contain"/>
      <div class="media-change-badge" onclick="event.stopPropagation(); document.getElementById('eventMediaInput').click()"><span style="margin-right:2px;">🔄</span> Ganti Foto</div>
    `;
    showToast('📸 Foto siap — klik Simpan');
  } else {
    showToast('⚠ Format file tidak didukung! Pilih file gambar.');
  }
}

async function saveEvent() {
  const judul = document.getElementById('eventJudul').value.trim();
  const tanggal = document.getElementById('eventTanggal').value.trim();
  const deskripsi = document.getElementById('eventDeskripsi').value.trim();

  if (!judul) {
    showToast('⚠ Judul event tidak boleh kosong!');
    return;
  }
  if (!tanggal) {
    showToast('⚠ Tanggal event tidak boleh kosong!');
    return;
  }
  if (!deskripsi) {
    showToast('⚠ Deskripsi event tidak boleh kosong!');
    return;
  }
  if (!eventPendingBase64) {
    showToast('⚠ Foto event tidak boleh kosong!');
    return;
  }

  const data = {
    judul,
    tanggal,
    deskripsi,
    mediaBase64: eventPendingBase64 || null,
    mediaType: eventPendingType || null,
    order: editEventId ? (eventItems.find(e => e.id === editEventId)?.order || Date.now()) : Date.now(),
    createdAt: serverTimestamp()
  };

  try {
    if (editEventId) {
      await updateDoc(doc(db, 'events', editEventId), {
        judul, tanggal, deskripsi,
        mediaBase64: eventPendingBase64 || null,
        mediaType: eventPendingType || null
      });
    } else {
      await addDoc(collection(db, 'events'), data);
    }
    closeEventModal();
    await loadEvents();
    showToast('✅ Event berhasil disimpan!');
  } catch (e) {
    showToast('⚠ Gagal menyimpan: ' + e.message);
  }
}

async function deleteEvent(id) {
  openConfirmModal('Hapus event ini?', async () => {
    try {
      await deleteDoc(doc(db, 'events', id));
      await loadEvents();
      showToast('🗑 Event dihapus');
    } catch (e) {
      showToast('⚠ Gagal menghapus: ' + e.message);
    }
  });
}

function openConfirmModal(message, onConfirm) {
  const overlay = document.getElementById('confirmModal');
  const messageEl = document.getElementById('confirmMessage');
  const actionButton = document.getElementById('confirmActionButton');
  if (!overlay || !messageEl || !actionButton) {
    return onConfirm();
  }

  messageEl.textContent = message;
  overlay.classList.add('open');
  actionButton.onclick = async () => {
    overlay.classList.remove('open');
    await onConfirm();
  };
}

function closeConfirmModal() {
  const overlay = document.getElementById('confirmModal');
  if (!overlay) return;
  overlay.classList.remove('open');
}

function closeEventModal() {
  document.getElementById('eventModal').classList.remove('open');
}

let articleItems = [];
let editArticleId = null;
let articlePendingImages = [];
let draggedArticleImageIndex = null;

async function loadArticles() {
  try {
    const snap = await getDocs(query(collection(db, 'articles'), orderBy('order', 'desc')));
    articleItems = [];
    snap.forEach(d => articleItems.push({ ...d.data(), id: d.id }));
    renderArticleTable();
  } catch (e) { showToast('⚠ Gagal memuat artikel: ' + e.message); }
}

function renderArticleTable() {
  const tbody = document.getElementById('articleAdminTableBody');
  if (!tbody) return;
  if (articleItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px">Belum ada data artikel.</td></tr>`;
    return;
  }
  tbody.innerHTML = '';
  articleItems.forEach(item => {
    const tr = document.createElement('tr');
    const imageHtml = item.images && item.images.length
      ? `<img src="${escapeHtml(item.images[0])}" style="width:100px;height:56px;object-fit:cover;border-radius:4px" alt="${escapeHtml(item.judul)}"/>`
      : `<span style="font-size:24px">📰</span>`;
    const summary = item.deskripsi ? item.deskripsi.replace(/\n/g, ' ').slice(0, 120) : '-';
    const createdDate = item.createdAt ? formatTimestamp(item.createdAt) : '';
    const created = createdDate
      ? formatIndonesianDate(createdDate)
      : item.order
        ? formatIndonesianDate(formatTimestamp(item.order))
        : '-';
    tr.innerHTML = `
      <td>${imageHtml}</td>
      <td class="admin-title-cell">${formatAdminTitle(item.judul)}</td>
      <td><span class="hari-badge">${created}</span></td>
      <td style="color:var(--muted);max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(summary)}</td>
      <td>
        <button class="btn-sm">✏️ Edit</button>
        <button class="btn-danger" style="margin-left:5px">🗑</button>
      </td>
    `;
    const [editButton, deleteButton] = tr.querySelectorAll('button');
    editButton.addEventListener('click', () => openArticleModal(item.id));
    deleteButton.addEventListener('click', () => deleteArticle(item.id));
    tbody.appendChild(tr);
  });
}

function openArticleModal(id) {
  editArticleId = id || null;
  articlePendingImages = [];
  document.getElementById('articleModalTitle').textContent = id ? 'Edit Artikel' : 'Tambah Artikel';
  document.getElementById('articleJudul').value = '';
  document.getElementById('articleDeskripsi').value = '';
  document.getElementById('articleImagesInput').value = '';
  const previewEl = document.getElementById('articleImagePreview');
  if (previewEl) previewEl.innerHTML = '<div class="article-thumbs" id="articleThumbGrid"></div>';

  if (id) {
    const item = articleItems.find(a => a.id === id);
    if (item) {
      document.getElementById('articleJudul').value = item.judul || '';
      document.getElementById('articleDeskripsi').value = item.deskripsi || '';
      articlePendingImages = Array.isArray(item.images) ? [...item.images] : [];
    }
  }

  renderArticleImagePreview();
  document.getElementById('articleModal').classList.add('open');
}

async function previewArticleImages(files) {
  if (!files || !files.length) return;
  const selected = Array.from(files);
  showToast('Memproses gambar artikel...');
  for (const file of selected) {
    if (!file.type.startsWith('image/')) continue;
    const base64 = await compressToBase64(file, 1200, 0.78);
    if (!base64) continue;
    articlePendingImages.push(base64);
  }
  window._targetThumbIndex = null;
  if (!articlePendingImages.length) {
    showToast('Pilih minimal 1 gambar valid untuk artikel');
    return;
  }
  const input = document.getElementById('articleImagesInput');
  if (input) input.value = '';
  renderArticleImagePreview();
  showToast('Gambar artikel siap. Klik Simpan.');
}

function renderArticleImagePreview() {
  const preview = document.getElementById('articleImagePreview');
  if (!preview) return;

  let html = '<div class="article-thumbs">';
  articlePendingImages.forEach((src, i) => {
    html += `
        <div class="thumb-item" draggable="true" data-idx="${i}" id="thumb-${i}">
          <img class="thumb-img" src="${escapeHtml(src)}" alt="Preview ${i + 1}" />
          <div class="thumb-controls">
            <button class="thumb-btn thumb-edit" data-idx="${i}" title="Edit">Edit</button>
            <button class="thumb-btn thumb-delete" data-idx="${i}" title="Hapus">X</button>
          </div>
          <div class="thumb-drag-handle">Drag</div>
        </div>`;
  });
  html += `
        <div class="thumb-item thumb-empty" data-idx="${articlePendingImages.length}" id="thumb-add">
          <div class="thumb-plus">+</div>
        </div>`;
  html += '</div>';

  const grid = preview.querySelector('#articleThumbGrid');
  if (!grid) return;
  grid.innerHTML = html;

  for (let i = 0; i < articlePendingImages.length; i++) {
    const filledEl = grid.querySelector(`#thumb-${i}`);
    if (!filledEl) continue;

    filledEl.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', i);
      e.dataTransfer.effectAllowed = 'move';
      draggedArticleImageIndex = i;
      filledEl.classList.add('dragging');
    });
    filledEl.addEventListener('dragend', () => {
      draggedArticleImageIndex = null;
      filledEl.classList.remove('dragging');
    });
    filledEl.addEventListener('dragover', e => e.preventDefault());
    filledEl.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      const transferIdx = Number(e.dataTransfer.getData('text/plain'));
      const srcIdx = Number.isFinite(transferIdx) ? transferIdx : draggedArticleImageIndex;
      moveArticleImage(srcIdx, i);
      renderArticleImagePreview();
    });

    const editBtn = filledEl.querySelector('.thumb-edit');
    if (editBtn) editBtn.addEventListener('click', e => {
      e.stopPropagation();
      window._replaceThumbIndex = i;
      document.getElementById('articleReplaceInput').click();
    });

    const delBtn = filledEl.querySelector('.thumb-delete');
    if (delBtn) delBtn.addEventListener('click', e => {
      e.stopPropagation();
      articlePendingImages.splice(i, 1);
      renderArticleImagePreview();
    });
  }

  const addEl = grid.querySelector('#thumb-add');
  if (!addEl) return;

  addEl.addEventListener('dragover', e => e.preventDefault());
  addEl.addEventListener('drop', e => {
    e.preventDefault();
    e.stopPropagation();
    const transferIdx = Number(e.dataTransfer.getData('text/plain'));
    const srcIdx = Number.isFinite(transferIdx) ? transferIdx : draggedArticleImageIndex;
    moveArticleImage(srcIdx, articlePendingImages.length);
    renderArticleImagePreview();
  });
  addEl.addEventListener('click', e => {
    e.stopPropagation();
    window._targetThumbIndex = articlePendingImages.length;
    document.getElementById('articleImagesInput').click();
  });
}

function moveArticleImage(sourceIndex, targetIndex) {
  if (!Number.isInteger(sourceIndex) || !Number.isInteger(targetIndex)) return;
  if (sourceIndex < 0 || sourceIndex >= articlePendingImages.length) return;

  const [moved] = articlePendingImages.splice(sourceIndex, 1);
  if (!moved) return;

  let insertIndex = targetIndex;
  if (sourceIndex < targetIndex) insertIndex -= 1;
  insertIndex = Math.max(0, Math.min(insertIndex, articlePendingImages.length));
  articlePendingImages.splice(insertIndex, 0, moved);
}

async function replaceArticleImage(file) {
  if (!file) return;
  const idx = window._replaceThumbIndex;
  window._replaceThumbIndex = null;
  if (!Number.isFinite(idx) || idx < 0 || idx >= articlePendingImages.length) return;
  showToast('⏳ Memproses gambar pengganti...');
  const base64 = await compressToBase64(file, 1200, 0.78);
  if (!base64) { showToast('⚠ Gagal memproses gambar pengganti'); return; }
  articlePendingImages[idx] = base64;
  renderArticleImagePreview();
  showToast('✅ Gambar diganti');
}

window.replaceArticleImage = replaceArticleImage;

async function saveArticle() {
  const judul = document.getElementById('articleJudul').value.trim();
  const deskripsi = document.getElementById('articleDeskripsi').value.trim();
  if (!judul) {
    showToast('⚠ Judul artikel tidak boleh kosong!');
    return;
  }
  if (!deskripsi) {
    showToast('⚠ Deskripsi artikel tidak boleh kosong!');
    return;
  }
  if (!articlePendingImages.length) {
    showToast('⚠ Gambar artikel minimal 1 foto!');
    return;
  }
  const data = {
    judul,
    deskripsi,
    images: articlePendingImages,
    order: editArticleId ? (articleItems.find(a => a.id === editArticleId)?.order || Date.now()) : Date.now(),
    createdAt: editArticleId ? (articleItems.find(a => a.id === editArticleId)?.createdAt || serverTimestamp()) : serverTimestamp()
  };
  try {
    if (editArticleId) {
      await updateDoc(doc(db, 'articles', editArticleId), {
        judul,
        deskripsi,
        images: articlePendingImages
      });
    } else {
      await addDoc(collection(db, 'articles'), data);
    }
    closeArticleModal();
    await loadArticles();
    showToast('✅ Artikel berhasil disimpan!');
  } catch (e) {
    showToast('⚠ Gagal menyimpan artikel: ' + e.message);
  }
}

async function deleteArticle(id) {
  openConfirmModal('Hapus artikel ini?', async () => {
    try {
      await deleteDoc(doc(db, 'articles', id));
      await loadArticles();
      showToast('🗑 Artikel dihapus');
    } catch (e) {
      showToast('⚠ Gagal menghapus artikel: ' + e.message);
    }
  });
}

function closeArticleModal() {
  document.getElementById('articleModal').classList.remove('open');
}

// Bind to window for global access
window.loadEvents = loadEvents;
window.openEventModal = openEventModal;
window.closeEventModal = closeEventModal;
window.saveEvent = saveEvent;
window.deleteEvent = deleteEvent;
window.editEvent = openEventModal;
window.previewEventMedia = previewEventMedia;
window.loadArticles = loadArticles;
window.openArticleModal = openArticleModal;
window.closeArticleModal = closeArticleModal;
window.saveArticle = saveArticle;
window.deleteArticle = deleteArticle;
window.editArticle = openArticleModal;
window.previewArticleImages = previewArticleImages;
window.closeConfirmModal = closeConfirmModal;

// Drag & drop — event media preview
const emp = document.getElementById('eventMediaPreview');
if (emp) {
  emp.addEventListener('dragover', e => {
    e.preventDefault();
    emp.classList.add('drag-over');
  });
  emp.addEventListener('dragleave', () => emp.classList.remove('drag-over'));
  emp.addEventListener('drop', e => {
    e.preventDefault();
    emp.classList.remove('drag-over');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      previewEventMedia(e.dataTransfer.files[0]);
    }
  });
}

// Drag & drop — article image preview
const aip = document.getElementById('articleImagePreview');
if (aip) {
  aip.addEventListener('dragover', e => {
    e.preventDefault();
    aip.classList.add('drag-over');
  });
  aip.addEventListener('dragleave', () => aip.classList.remove('drag-over'));
  aip.addEventListener('drop', e => {
    e.preventDefault();
    aip.classList.remove('drag-over');
    if (e.dataTransfer.files && e.dataTransfer.files.length) {
      previewArticleImages(e.dataTransfer.files);
    }
  });
}

// ===== TOAST =====
function showToast(msg, dur) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), dur || 3000);
}
window.showToast = showToast;


// ============================================================
// IMAGE COMPRESSION → BASE64
// ============================================================
function compressToBase64(file, maxW, quality) {
  return new Promise(res => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const ratio = Math.min(1, maxW / img.width);
      const w = Math.round(img.width  * ratio);
      const h = Math.round(img.height * ratio);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      res(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(null); };
    img.src = url;
  });
}


// ============================================================
// DASHBOARD STATS
// ============================================================
async function updateDashboardStats() {
  try {
    const [galeriSnap, pengurusSnap, jadwalSnap, quotesSnap] = await Promise.all([
      getDocs(collection(db, 'galeri')),
      getDocs(collection(db, 'pengurus')),
      getDoc(doc(db, 'imam_muadzin', 'jadwal')),
      getDoc(doc(db, 'quotes_of_day', 'quotes'))
    ]);
    document.getElementById('statGaleri').textContent   = galeriSnap.size;
    document.getElementById('statPengurus').textContent = pengurusSnap.size;
    const jadwal = jadwalSnap.exists() ? jadwalSnap.data() : {};
    document.getElementById('statImam').textContent    = (jadwal.imam    || []).length;
    document.getElementById('statMuadzin').textContent = (jadwal.muadzin || []).length;
    const qData   = quotesSnap.exists() ? quotesSnap.data() : {};
    const filledQ = Object.values(qData).filter(q => q && q.text).length;
    const statQEl = document.getElementById('statQuotes');
    if (statQEl) statQEl.textContent = filledQ + '/7';
  } catch (e) { console.error(e); }
}


// ============================================================
// INFORMASI MASJID
// ============================================================
let fiturRows = [];

async function loadInfoForm() {
  try {
    const [infoSnap, fiturSnap, prmaDescSnap] = await Promise.all([
      getDoc(doc(db, 'masjid_info', 'info')),
      getDoc(doc(db, 'masjid_info', 'fitur')),
      getDoc(doc(db, 'masjid_info', 'prma_desc'))
    ]);
    if (infoSnap.exists()) {
      const d = infoSnap.data();
      document.getElementById('infoJudul').value     = d.judul     || '';
      document.getElementById('infoDeskripsi').value = d.deskripsi || '';
      document.getElementById('infoKapasitas').value = d.kapasitas || '';
      document.getElementById('infoBerdiri').value   = d.berdiri   || '';
      document.getElementById('infoLuas').value      = d.luas      || '';
      document.getElementById('infoMenara').value    = d.menara    || '';
      document.getElementById('footerInstagram').value = d.footerInstagram || '';
      document.getElementById('footerYoutube').value    = d.footerYoutube  || '';
      document.getElementById('footerLokasi').value     = d.footerLokasi   || '';
    }
    if (prmaDescSnap.exists()) {
      const pd = prmaDescSnap.data();
      document.getElementById('prmaInfoJudul').value     = pd.judul     || '';
      document.getElementById('prmaInfoDeskripsi').value = pd.deskripsi || '';
      document.getElementById('prmaInfoInstagram').value = pd.instagram || '';
      document.getElementById('prmaInfoTiktok').value    = pd.tiktok    || '';
      document.getElementById('prmaInfoYoutube').value   = pd.youtube   || '';
    }
    fiturRows = fiturSnap.exists() ? (fiturSnap.data().items || []) : [
      { icon: '🕌', judul: 'Ruang Utama Shalat',      deskripsi: 'Pusat ibadah dengan mihrab megah dan kubah utama yang menakjubkan.' },
      { icon: '🏛️', judul: 'Aula & Selasar Multifungsi', deskripsi: 'Ruang serbaguna untuk kajian, pengajian, dan kegiatan sosial.' },
      { icon: '📚', judul: 'Perpustakaan Islam',       deskripsi: 'Koleksi kitab dan buku Islam untuk pendidikan agama.' },
      { icon: '🌿', judul: 'Halaman & Taman Asri',    deskripsi: 'Area luar masjid yang rindang dan nyaman.' },
    ];
    renderFiturRows();
  } catch (e) { showToast('⚠ Gagal memuat data: ' + e.message); }
}

function renderFiturRows() {
  const container = document.getElementById('fiturList');
  container.innerHTML = fiturRows.map((f, i) => `
    <div style="display:grid;grid-template-columns:60px 1fr 2fr auto;gap:10px;align-items:center;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:10px;padding:12px">
      <div class="form-group" style="margin:0">
        <input type="text" value="${escapeHtml(f.icon)}" onchange="fiturRows[${i}].icon=this.value" style="text-align:center;font-size:18px" maxlength="4"/>
      </div>
      <div class="form-group" style="margin:0">
        <input type="text" value="${escapeHtml(f.judul)}" onchange="fiturRows[${i}].judul=this.value" placeholder="Judul Fitur"/>
      </div>
      <div class="form-group" style="margin:0">
        <input type="text" value="${escapeHtml(f.deskripsi)}" onchange="fiturRows[${i}].deskripsi=this.value" placeholder="Deskripsi"/>
      </div>
      <button class="btn-danger" style="padding:6px 10px" onclick="confirmDeleteFiturRow(${i})">🗑</button>
    </div>`).join('');
}

function addFiturRow() {
  fiturRows.push({ icon: '🕌', judul: '', deskripsi: '' });
  renderFiturRows();
}

function deleteFiturRow(i) {
  fiturRows.splice(i, 1);
  renderFiturRows();
}

function confirmDeleteFiturRow(i) {
  openConfirmModal('Hapus fitur ini?', () => { deleteFiturRow(i); });
}

async function saveInfoMasjid() {
  // Sync any inline edits before saving
  document.querySelectorAll('#fiturList > div').forEach((div, i) => {
    const inputs = div.querySelectorAll('input');
    if (fiturRows[i]) {
      fiturRows[i].icon      = inputs[0].value;
      fiturRows[i].judul     = inputs[1].value;
      fiturRows[i].deskripsi = inputs[2].value;
    }
  });

  const info = {
    judul:     document.getElementById('infoJudul').value,
    deskripsi: document.getElementById('infoDeskripsi').value,
    kapasitas: document.getElementById('infoKapasitas').value,
    berdiri:   document.getElementById('infoBerdiri').value,
    luas:      document.getElementById('infoLuas').value,
    menara:    document.getElementById('infoMenara').value,
    footerInstagram: document.getElementById('footerInstagram').value.trim(),
    footerYoutube:   document.getElementById('footerYoutube').value.trim(),
    footerLokasi:    document.getElementById('footerLokasi').value.trim(),
  };

  const prmaDesc = {
    judul:     document.getElementById('prmaInfoJudul').value,
    deskripsi: document.getElementById('prmaInfoDeskripsi').value,
    instagram: document.getElementById('prmaInfoInstagram').value.trim(),
    tiktok:    document.getElementById('prmaInfoTiktok').value.trim(),
    youtube:   document.getElementById('prmaInfoYoutube').value.trim(),
  };

  try {
    await Promise.all([
      setDoc(doc(db, 'masjid_info', 'info'),  info),
      setDoc(doc(db, 'masjid_info', 'fitur'), { items: fiturRows }),
      setDoc(doc(db, 'masjid_info', 'prma_desc'), prmaDesc)
    ]);
    showToast('✅ Informasi masjid berhasil disimpan!');
  } catch (e) { showToast('⚠ Gagal simpan: ' + e.message); }
}

window.addFiturRow    = addFiturRow;
window.deleteFiturRow = deleteFiturRow;
window.confirmDeleteFiturRow = confirmDeleteFiturRow;
window.saveInfoMasjid = saveInfoMasjid;


// ============================================================
// PROFIL PENGURUS
// ============================================================
let pengurusItems       = [];
let editPengurusId      = null;
let pengurusPendingBase64 = null;

async function loadPengurus() {
  try {
    const snap = await getDocs(query(collection(db, 'pengurus'), orderBy('order', 'asc')));
    pengurusItems = [];
    snap.forEach(d => pengurusItems.push({ ...d.data(), id: d.id }));
    renderPengurusGrid();
  } catch (e) { showToast('⚠ Gagal memuat pengurus: ' + e.message); }
}

function renderPengurusGrid() {
  const grid = document.getElementById('pengurusAdminGrid');
  if (pengurusItems.length === 0) {
    grid.innerHTML = '<div style="color:var(--muted);font-size:13px;padding:20px">Belum ada data pengurus.</div>';
    return;
  }
  grid.innerHTML = '';
  pengurusItems.forEach(item => {
    const card = document.createElement('div');
    card.className = 'pengurus-admin-card';
    const avatarHtml = item.fotoBase64
      ? `<img class="pengurus-admin-avatar" src="${escapeHtml(item.fotoBase64)}" alt="${escapeHtml(item.nama)}"/>`
      : `<div class="pengurus-admin-placeholder">👤</div>`;
    card.innerHTML = `
      ${avatarHtml}
      <div class="pengurus-admin-jabatan">${escapeHtml(item.jabatan || 'Pengurus')}</div>
      <div class="pengurus-admin-nama">${escapeHtml(item.nama || '-')}</div>
      <div style="font-size:11px;color:var(--muted)">${escapeHtml(item.periode || '')}</div>
      <div class="pengurus-admin-actions">
        <button class="btn-sm">✏️ Edit</button>
        <button class="btn-danger">🗑</button>
      </div>`;
    const [editButton, deleteButton] = card.querySelectorAll('button');
    editButton.addEventListener('click', () => editPengurus(item.id));
    deleteButton.addEventListener('click', () => deletePengurus(item.id));
    grid.appendChild(card);
  });
}

function openPengurusModal(id) {
  editPengurusId       = id || null;
  pengurusPendingBase64 = null;

  document.getElementById('pengurusModalTitle').textContent = id ? 'Edit Pengurus' : 'Tambah Pengurus';
  document.getElementById('pengurusNama').value    = '';
  document.getElementById('pengurusJabatan').value = '';
  document.getElementById('pengurusPeriode').value = '';
  document.getElementById('pengurusFotoInput').value = '';
  document.getElementById('pengurusAvatarPreview').innerHTML = '👤';

  if (id) {
    const item = pengurusItems.find(p => p.id === id);
    if (item) {
      document.getElementById('pengurusNama').value    = item.nama    || '';
      document.getElementById('pengurusJabatan').value = item.jabatan || '';
      document.getElementById('pengurusPeriode').value = item.periode || '';
      if (item.fotoBase64) {
        document.getElementById('pengurusAvatarPreview').innerHTML =
          `<img src="${escapeHtml(item.fotoBase64)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>`;
        pengurusPendingBase64 = item.fotoBase64;
      }
    }
  }
  document.getElementById('pengurusModal').classList.add('open');
}

async function previewPengurusFoto(file) {
  if (!file || !file.type.startsWith('image/')) return;
  showToast('⏳ Memproses foto...', 10000);
  pengurusPendingBase64 = await compressToBase64(file, 600, 0.85);
  document.getElementById('pengurusAvatarPreview').innerHTML =
    `<img src="${pengurusPendingBase64}" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>`;
  showToast('📷 Foto siap — klik Simpan');
}
window.previewPengurusFoto = previewPengurusFoto;

async function savePengurus() {
  const nama    = document.getElementById('pengurusNama').value.trim();
  const jabatan = document.getElementById('pengurusJabatan').value.trim();
  const periode = document.getElementById('pengurusPeriode').value.trim();
  if (!nama || !jabatan) { showToast('⚠ Nama dan Jabatan wajib diisi!'); return; }

  const data = {
    nama, jabatan, periode,
    fotoBase64: pengurusPendingBase64 || null,
    order:      Date.now(),
    createdAt:  serverTimestamp()
  };

  try {
    if (editPengurusId) {
      await updateDoc(doc(db, 'pengurus', editPengurusId),
        { nama, jabatan, periode, fotoBase64: pengurusPendingBase64 || null });
    } else {
      await addDoc(collection(db, 'pengurus'), data);
    }
    closePengurusModal();
    await loadPengurus();
    showToast('✅ Pengurus berhasil disimpan!');
  } catch (e) { showToast('⚠ Gagal simpan: ' + e.message); }
}

async function deletePengurus(id) {
  openConfirmModal('Hapus pengurus ini?', async () => {
    try {
      await deleteDoc(doc(db, 'pengurus', id));
      await loadPengurus();
      showToast('🗑 Pengurus dihapus');
    } catch (e) { showToast('⚠ ' + e.message); }
  });
}

function closePengurusModal() {
  document.getElementById('pengurusModal').classList.remove('open');
}

function editPengurus(id) { openPengurusModal(id); }

window.openPengurusModal  = openPengurusModal;
window.closePengurusModal = closePengurusModal;
window.editPengurus       = editPengurus;
window.deletePengurus     = deletePengurus;
window.savePengurus       = savePengurus;

document.getElementById('pengurusFotoInput')
  .addEventListener('change', e => previewPengurusFoto(e.target.files[0]));


// ============================================================
// IMAM & MUADZIN
// ============================================================
let imamData = [], muadzinData = [];
let imamMuadzinSectionTampil = true;

async function loadImamMuadzin() {
  try {
    const snap  = await getDoc(doc(db, 'imam_muadzin', 'jadwal'));
    imamData    = snap.exists() ? (snap.data().imam    || []) : [];
    muadzinData = snap.exists() ? (snap.data().muadzin || []) : [];
    imamMuadzinSectionTampil = snap.exists() ? (snap.data().sectionTampil !== false) : true;
    const toggleEl = document.getElementById('imamMuadzinSectionToggle');
    if (toggleEl) toggleEl.checked = imamMuadzinSectionTampil;
    renderImamMuadzinTables();
  } catch (e) { showToast('⚠ ' + e.message); }
}

function renderImamMuadzinTables() { renderImamTable(); renderMuadzinTable(); }

function renderImamTable() {
  const tbody = document.getElementById('imamTableBody');
  tbody.innerHTML = imamData.length === 0
    ? `<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:16px">Belum ada data imam</td></tr>`
    : imamData.map((item, i) => `
        <tr>
          <td><span class="hari-badge">${escapeHtml(item.hari)}</span></td>
          <td>${escapeHtml(item.nama)}</td>
          <td style="color:var(--muted)">${escapeHtml(item.keterangan || '-')}</td>
          <td><button class="btn-danger" onclick="confirmDeleteImamRow(${i})">🗑</button></td>
        </tr>`).join('');
}

function renderMuadzinTable() {
  const tbody = document.getElementById('muadzinTableBody');
  tbody.innerHTML = muadzinData.length === 0
    ? `<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:16px">Belum ada data muadzin</td></tr>`
    : muadzinData.map((item, i) => `
        <tr>
          <td><span class="hari-badge">${escapeHtml(item.hari)}</span></td>
          <td>${escapeHtml(item.nama)}</td>
          <td style="color:var(--muted)">${escapeHtml(item.keterangan || '-')}</td>
          <td><button class="btn-danger" onclick="confirmDeleteMuadzinRow(${i})">🗑</button></td>
        </tr>`).join('');
}

function addImamRow() {
  const hari = document.getElementById('addImamHari').value;
  const nama = document.getElementById('addImamNama').value.trim();
  const ket  = document.getElementById('addImamKet').value.trim();
  if (!nama) { showToast('⚠ Nama imam wajib diisi!'); return; }
  imamData.push({ hari, nama, keterangan: ket });
  document.getElementById('addImamNama').value = '';
  document.getElementById('addImamKet').value  = '';
  renderImamTable();
}

function addMuadzinRow() {
  const hari = document.getElementById('addMuadzinHari').value;
  const nama = document.getElementById('addMuadzinNama').value.trim();
  const ket  = document.getElementById('addMuadzinKet').value.trim();
  if (!nama) { showToast('⚠ Nama muadzin wajib diisi!'); return; }
  muadzinData.push({ hari, nama, keterangan: ket });
  document.getElementById('addMuadzinNama').value = '';
  document.getElementById('addMuadzinKet').value  = '';
  renderMuadzinTable();
}

function deleteImamRow(i)    { imamData.splice(i, 1);    renderImamTable(); }
function deleteMuadzinRow(i) { muadzinData.splice(i, 1); renderMuadzinTable(); }

function confirmDeleteImamRow(i) {
  openConfirmModal('Hapus jadwal imam ini?', () => { deleteImamRow(i); });
}

function confirmDeleteMuadzinRow(i) {
  openConfirmModal('Hapus jadwal muadzin ini?', () => { deleteMuadzinRow(i); });
}

// Toggle master — sembunyikan/tampilkan SELURUH bagian Imam & Muadzin di beranda, langsung tersimpan
async function toggleImamMuadzinSection() {
  const toggleEl = document.getElementById('imamMuadzinSectionToggle');
  imamMuadzinSectionTampil = toggleEl ? toggleEl.checked : !imamMuadzinSectionTampil;
  try {
    await setDoc(doc(db, 'imam_muadzin', 'jadwal'), {
      imam: imamData, muadzin: muadzinData, sectionTampil: imamMuadzinSectionTampil
    });
    showToast(imamMuadzinSectionTampil ? 'Bagian Imam & Muadzin ditampilkan di beranda' : 'Bagian Imam & Muadzin disembunyikan dari beranda');
  } catch (e) {
    showToast('⚠ Gagal menyimpan: ' + e.message);
    if (toggleEl) toggleEl.checked = !imamMuadzinSectionTampil; // revert kalau gagal
  }
}

async function saveImamMuadzin() {
  try {
    await setDoc(doc(db, 'imam_muadzin', 'jadwal'), {
      imam: imamData, muadzin: muadzinData, sectionTampil: imamMuadzinSectionTampil
    });
    showToast('✅ Jadwal imam & muadzin berhasil disimpan!');
    updateDashboardStats();
  } catch (e) { showToast('⚠ Gagal simpan: ' + e.message); }
}

window.addImamRow      = addImamRow;
window.addMuadzinRow   = addMuadzinRow;
window.deleteImamRow   = deleteImamRow;
window.deleteMuadzinRow = deleteMuadzinRow;
window.confirmDeleteImamRow = confirmDeleteImamRow;
window.confirmDeleteMuadzinRow = confirmDeleteMuadzinRow;
window.toggleImamMuadzinSection = toggleImamMuadzinSection;
window.saveImamMuadzin = saveImamMuadzin;


// ============================================================
// GALERI — Base64 di Firestore
// ============================================================
let galeriItems = [], galeriReplaceId = null;
let activeGaleriUploadKategori = 'luar';
window.activeGaleriUploadKategori = 'luar';

// ---- PRMA (Dokumentasi Kegiatan) ----
let editPrmaId = null;
let prmaPendingImages = [];
let draggedPrmaImageIndex = null;

function kategoriLabelGaleri(kategori) {
  return kategori === 'dalam' ? 'Foto bagian dalam' : 'Foto bagian luar';
}

function setActiveGaleriKategori(kategori) {
  activeGaleriUploadKategori = kategori === 'dalam' ? 'dalam' : 'luar';
  window.activeGaleriUploadKategori = activeGaleriUploadKategori;
  document.getElementById('galeriKategoriAktifText').textContent = kategoriLabelGaleri(activeGaleriUploadKategori);
}

function triggerAddGaleri(kategori) {
  setActiveGaleriKategori(kategori);
  document.getElementById('galeriAddInput').click();
}

function triggerBulkGaleri(kategori) {
  setActiveGaleriKategori(kategori);
  document.getElementById('galeriBulkInput').click();
}

async function loadGaleri() {
  const gridLuar = document.getElementById('galeriAdminGridLuar');
  const gridDalam = document.getElementById('galeriAdminGridDalam');
  gridLuar.innerHTML = '<div style="color:var(--muted);text-align:center;padding:30px;grid-column:1/-1">⏳ Memuat...</div>';
  gridDalam.innerHTML = '<div style="color:var(--muted);text-align:center;padding:30px;grid-column:1/-1">⏳ Memuat...</div>';
  try {
    const snap = await getDocs(query(collection(db, 'galeri'), orderBy('order', 'asc')));
    galeriItems = [];
    snap.forEach(d => galeriItems.push({ ...d.data(), id: d.id }));
    document.getElementById('galeriCount').textContent = galeriItems.length + ' foto';
    renderGaleriGrid();
    updateDashboardStats();
  } catch (e) {
    showToast('⚠ Gagal memuat galeri: ' + e.message);
    gridLuar.innerHTML = '';
    gridDalam.innerHTML = '';
  }
}

function renderGaleriGrid() {
  const gridLuar = document.getElementById('galeriAdminGridLuar');
  const gridDalam = document.getElementById('galeriAdminGridDalam');
  const gridPrma = document.getElementById('galeriAdminGridPrma');
  gridLuar.innerHTML = '';
  gridDalam.innerHTML = '';
  if (gridPrma) gridPrma.innerHTML = '';

  const itemsLuar = galeriItems.filter(item => (item.kategori || 'luar') === 'luar');
  const itemsDalam = galeriItems.filter(item => item.kategori === 'dalam');
  const itemsPrma = galeriItems.filter(item => item.kategori === 'prma');
  document.getElementById('galeriCountLuar').textContent = itemsLuar.length + ' foto';
  document.getElementById('galeriCountDalam').textContent = itemsDalam.length + ' foto';
  if (document.getElementById('galeriCountPrma')) {
    document.getElementById('galeriCountPrma').textContent = itemsPrma.length + ' foto';
  }

  function renderItems(items, grid, offset) {
    if (items.length === 0) {
      grid.innerHTML = '<div style="color:var(--muted);text-align:center;padding:24px;grid-column:1/-1">Belum ada foto.</div>';
      return;
    }
    items.forEach((item, idx) => {
      const div = document.createElement('div');
      div.className = 'galeri-admin-item';
      div.innerHTML = `
        <img src="${escapeHtml(item.base64)}" alt="Foto ${offset + idx + 1}" loading="lazy"/>
        <div class="galeri-item-num">#${offset + idx + 1}</div>
        <div class="galeri-item-overlay">
          <div class="galeri-item-actions">
            <button class="btn-item-replace">🔄 Ganti</button>
            <button class="btn-item-delete">🗑</button>
          </div>
        </div>`;
      const [editButton, deleteButton] = div.querySelectorAll('.galeri-item-actions button');
      editButton.addEventListener('click', () => triggerReplace(item.id));
      deleteButton.addEventListener('click', () => deleteGaleriItem(item.id));
      grid.appendChild(div);
    });
  }

  function renderPrmaItems(items, grid) {
    if (!grid) return;
    if (items.length === 0) {
      grid.innerHTML = '<div style="color:var(--muted);text-align:center;padding:24px;grid-column:1/-1">Belum ada foto kegiatan.</div>';
      return;
    }
    items.forEach((item) => {
      const imgs = Array.isArray(item.images) && item.images.length ? item.images : (item.base64 ? [item.base64] : []);
      const cover = imgs[0] || '';
      const countBadge = imgs.length > 1
        ? `<div class="galeri-item-num" style="left:auto;right:8px">📷 ${imgs.length}</div>`
        : '';
      const div = document.createElement('div');
      div.className = 'galeri-admin-item';
      div.innerHTML = `
        <img src="${escapeHtml(cover)}" alt="${escapeHtml(item.judul || 'Kegiatan PRMA')}" loading="lazy"/>
        ${countBadge}
        <div class="galeri-item-overlay" style="opacity:1;background:linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.1) 70%, transparent 100%)">
          <div style="margin-bottom:8px">
            <div style="color:#fff;font-size:12px;font-weight:700;line-height:1.3;margin-bottom:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${escapeHtml(item.judul || '(Tanpa judul)')}</div>
            <div style="color:var(--gold);font-size:10px">${escapeHtml(formatIndonesianDate(item.tanggal) || '-')}</div>
          </div>
          <div class="galeri-item-actions">
            <button class="btn-item-replace">✏️ Edit</button>
            <button class="btn-item-delete">🗑</button>
          </div>
        </div>`;
      const [editButton, deleteButton] = div.querySelectorAll('.galeri-item-actions button');
      editButton.addEventListener('click', () => openPrmaModal(item.id));
      deleteButton.addEventListener('click', () => deletePrmaItem(item.id));
      grid.appendChild(div);
    });
  }

  renderItems(itemsLuar, gridLuar, 0);
  renderItems(itemsDalam, gridDalam, itemsLuar.length);
  renderPrmaItems(itemsPrma, gridPrma);
}

async function addGaleriFiles(files, kategori) {
  if (!files || files.length === 0) return;
  const arr = Array.from(files).filter(f => f.type.startsWith('image/'));
  if (arr.length === 0) return;
  const kategoriFinal = kategori === 'dalam' ? 'dalam' : 'luar';

  document.getElementById('galeriProgress').style.display = 'block';
  document.getElementById('galeriProgressFill').style.width = '0%';
  showToast('⏳ Menyimpan ' + arr.length + ' ' + kategoriLabelGaleri(kategoriFinal).toLowerCase() + ' ke Firestore...', 60000);

  for (let i = 0; i < arr.length; i++) {
    const base64 = await compressToBase64(arr[i], 1200, 0.78);
    if (!base64) continue;
    await addDoc(collection(db, 'galeri'), {
      base64,
      kategori: kategoriFinal,
      order: Date.now() + i,
      createdAt: serverTimestamp()
    });
    document.getElementById('galeriProgressFill').style.width =
      Math.round(((i + 1) / arr.length) * 100) + '%';
  }

  document.getElementById('galeriProgress').style.display = 'none';
  await loadGaleri();
  showToast('✅ ' + arr.length + ' ' + kategoriLabelGaleri(kategoriFinal).toLowerCase() + ' berhasil disimpan!');
  document.getElementById('galeriAddInput').value  = '';
  document.getElementById('galeriBulkInput').value = '';
}

function triggerReplace(id) {
  galeriReplaceId = id;
  document.getElementById('galeriReplaceInput').value = '';
  document.getElementById('galeriReplaceInput').click();
}

async function replaceGaleriFile(file) {
  if (!file || !galeriReplaceId) return;
  showToast('⏳ Memproses...', 15000);
  const base64 = await compressToBase64(file, 1200, 0.78);
  if (!base64) { showToast('⚠ Gagal proses foto'); return; }
  await updateDoc(doc(db, 'galeri', galeriReplaceId), { base64 });
  galeriReplaceId = null;
  await loadGaleri();
  showToast('✅ Foto berhasil diganti!');
}

async function deleteGaleriItem(id) {
  openConfirmModal('Hapus foto ini?', async () => {
    await deleteDoc(doc(db, 'galeri', id));
    await loadGaleri();
    showToast('🗑 Foto dihapus');
  });
}

async function confirmClearGaleri() {
  openConfirmModal('Hapus SEMUA foto dari galeri?', async () => {
    const snap  = await getDocs(collection(db, 'galeri'));
    const batch = writeBatch(db);
    snap.forEach(d => batch.delete(d.ref));
    await batch.commit();
    await loadGaleri();
    showToast('🗑 Semua foto galeri dihapus');
  });
}

window.triggerReplace     = triggerReplace;
window.deleteGaleriItem   = deleteGaleriItem;
window.confirmClearGaleri = confirmClearGaleri;
window.addGaleriFiles     = addGaleriFiles;
window.triggerAddGaleri   = triggerAddGaleri;
window.triggerBulkGaleri  = triggerBulkGaleri;

document.getElementById('galeriReplaceInput')
  .addEventListener('change', e => replaceGaleriFile(e.target.files[0]));

// Drag & drop — galeri
const dz = document.getElementById('galeriDropZone');
dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag-over'); });
dz.addEventListener('dragleave', ()  => dz.classList.remove('drag-over'));
dz.addEventListener('drop', e => {
  e.preventDefault(); dz.classList.remove('drag-over');
  addGaleriFiles(e.dataTransfer.files, activeGaleriUploadKategori);
});

// ============================================================
// PRMA — Dokumentasi Kegiatan (foto banyak + judul + tanggal + deskripsi)
// ============================================================
function openPrmaModal(id) {
  editPrmaId = id || null;
  prmaPendingImages = [];

  document.getElementById('prmaModalTitle').textContent = id ? 'Edit Foto Kegiatan PRMA' : 'Tambah Foto Kegiatan PRMA';
  document.getElementById('prmaJudul').value = '';
  document.getElementById('prmaTanggal').value = '';
  document.getElementById('prmaDeskripsi').value = '';
  document.getElementById('prmaImagesInput').value = '';
  const previewEl = document.getElementById('prmaImagePreview');
  if (previewEl) previewEl.innerHTML = '<div class="article-thumbs" id="prmaThumbGrid"></div>';

  if (id) {
    const item = galeriItems.find(g => g.id === id);
    if (item) {
      document.getElementById('prmaJudul').value = item.judul || '';
      let dateVal = '';
      if (item.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(item.tanggal)) dateVal = item.tanggal;
      document.getElementById('prmaTanggal').value = dateVal;
      document.getElementById('prmaDeskripsi').value = item.deskripsi || '';
      // Kompatibel dengan data lama yang masih pakai field tunggal "base64"
      prmaPendingImages = Array.isArray(item.images) && item.images.length
        ? [...item.images]
        : (item.base64 ? [item.base64] : []);
    }
  }

  renderPrmaImagePreview();
  document.getElementById('prmaModal').classList.add('open');
}

function closePrmaModal() {
  document.getElementById('prmaModal').classList.remove('open');
}

async function previewPrmaImages(files) {
  if (!files || !files.length) return;
  const selected = Array.from(files);
  showToast('⏳ Memproses foto kegiatan...');
  for (const file of selected) {
    if (!file.type.startsWith('image/')) continue;
    const base64 = await compressToBase64(file, 1200, 0.8);
    if (!base64) continue;
    prmaPendingImages.push(base64);
  }
  if (!prmaPendingImages.length) {
    showToast('⚠ Pilih minimal 1 foto yang valid');
    return;
  }
  const input = document.getElementById('prmaImagesInput');
  if (input) input.value = '';
  renderPrmaImagePreview();
  showToast('📸 Foto siap — klik Simpan');
}

function renderPrmaImagePreview() {
  const preview = document.getElementById('prmaImagePreview');
  if (!preview) return;

  let html = '<div class="article-thumbs">';
  prmaPendingImages.forEach((src, i) => {
    html += `
        <div class="thumb-item" draggable="true" data-idx="${i}" id="prma-thumb-${i}">
          <img class="thumb-img" src="${escapeHtml(src)}" alt="Preview ${i + 1}" />
          <div class="thumb-controls">
            <button type="button" class="thumb-btn prma-thumb-edit" onclick="event.stopPropagation(); prmaThumbEditClick(${i})" title="Ganti">Edit</button>
            <button type="button" class="thumb-btn prma-thumb-delete" onclick="event.stopPropagation(); prmaThumbDeleteClick(${i})" title="Hapus">X</button>
          </div>
          <div class="thumb-drag-handle">Drag</div>
        </div>`;
  });
  html += `
        <button type="button" class="thumb-item thumb-empty" data-idx="${prmaPendingImages.length}" id="prma-thumb-add" onclick="prmaThumbAddClick()">
          <div class="thumb-plus">+</div>
        </button>`;
  html += '</div>';

  const grid = preview.querySelector('#prmaThumbGrid');
  if (!grid) return;
  grid.innerHTML = html;

  for (let i = 0; i < prmaPendingImages.length; i++) {
    const filledEl = grid.querySelector(`#prma-thumb-${i}`);
    if (!filledEl) continue;

    filledEl.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', i);
      e.dataTransfer.effectAllowed = 'move';
      draggedPrmaImageIndex = i;
      filledEl.classList.add('dragging');
    });
    filledEl.addEventListener('dragend', () => {
      draggedPrmaImageIndex = null;
      filledEl.classList.remove('dragging');
    });
    filledEl.addEventListener('dragover', e => e.preventDefault());
    filledEl.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      const transferIdx = Number(e.dataTransfer.getData('text/plain'));
      const srcIdx = Number.isFinite(transferIdx) ? transferIdx : draggedPrmaImageIndex;
      movePrmaImage(srcIdx, i);
      renderPrmaImagePreview();
    });
  }

  const addEl = grid.querySelector('#prma-thumb-add');
  if (!addEl) return;

  addEl.addEventListener('dragover', e => e.preventDefault());
  addEl.addEventListener('drop', e => {
    e.preventDefault();
    e.stopPropagation();
    const transferIdx = Number(e.dataTransfer.getData('text/plain'));
    const srcIdx = Number.isFinite(transferIdx) ? transferIdx : draggedPrmaImageIndex;
    movePrmaImage(srcIdx, prmaPendingImages.length);
    renderPrmaImagePreview();
  });
}

// Helper window-level functions — dipanggil langsung dari onclick="" di HTML
// supaya kompatibel di semua browser HP (sama seperti tombol upload galeri biasa yang sudah terbukti jalan).
window.prmaThumbAddClick = function () {
  document.getElementById('prmaImagesInput').click();
};
window.prmaThumbEditClick = function (i) {
  window._replacePrmaThumbIndex = i;
  document.getElementById('prmaReplaceInput').click();
};
window.prmaThumbDeleteClick = function (i) {
  prmaPendingImages.splice(i, 1);
  renderPrmaImagePreview();
};

function movePrmaImage(sourceIndex, targetIndex) {
  if (!Number.isInteger(sourceIndex) || !Number.isInteger(targetIndex)) return;
  if (sourceIndex < 0 || sourceIndex >= prmaPendingImages.length) return;

  const [moved] = prmaPendingImages.splice(sourceIndex, 1);
  if (!moved) return;

  let insertIndex = targetIndex;
  if (sourceIndex < targetIndex) insertIndex -= 1;
  insertIndex = Math.max(0, Math.min(insertIndex, prmaPendingImages.length));
  prmaPendingImages.splice(insertIndex, 0, moved);
}

async function replacePrmaImage(file) {
  if (!file) return;
  const idx = window._replacePrmaThumbIndex;
  window._replacePrmaThumbIndex = null;
  if (!Number.isFinite(idx) || idx < 0 || idx >= prmaPendingImages.length) return;
  showToast('⏳ Memproses foto pengganti...');
  const base64 = await compressToBase64(file, 1200, 0.8);
  if (!base64) { showToast('⚠ Gagal memproses foto pengganti'); return; }
  prmaPendingImages[idx] = base64;
  renderPrmaImagePreview();
  showToast('✅ Foto diganti');
}

async function savePrma() {
  const judul = document.getElementById('prmaJudul').value.trim();
  const tanggal = document.getElementById('prmaTanggal').value.trim();
  const deskripsi = document.getElementById('prmaDeskripsi').value.trim();

  if (!judul) { showToast('⚠ Judul kegiatan tidak boleh kosong!'); return; }
  if (!tanggal) { showToast('⚠ Tanggal kegiatan tidak boleh kosong!'); return; }
  if (!deskripsi) { showToast('⚠ Deskripsi kegiatan tidak boleh kosong!'); return; }
  if (!prmaPendingImages.length) { showToast('⚠ Foto kegiatan minimal 1 foto!'); return; }

  try {
    if (editPrmaId) {
      await updateDoc(doc(db, 'galeri', editPrmaId), {
        judul, tanggal, deskripsi,
        images: prmaPendingImages,
        base64: prmaPendingImages[0],
        kategori: 'prma'
      });
    } else {
      await addDoc(collection(db, 'galeri'), {
        judul, tanggal, deskripsi,
        images: prmaPendingImages,
        base64: prmaPendingImages[0],
        kategori: 'prma',
        order: Date.now(),
        createdAt: serverTimestamp()
      });
    }
    closePrmaModal();
    await loadGaleri();
    showToast('✅ Foto kegiatan PRMA berhasil disimpan!');
  } catch (e) {
    showToast('⚠ Gagal menyimpan: ' + e.message);
  }
}

async function deletePrmaItem(id) {
  openConfirmModal('Hapus foto kegiatan ini?', async () => {
    await deleteDoc(doc(db, 'galeri', id));
    await loadGaleri();
    showToast('🗑 Foto kegiatan dihapus');
  });
}

window.openPrmaModal    = openPrmaModal;
window.closePrmaModal   = closePrmaModal;
window.previewPrmaImages = previewPrmaImages;
window.replacePrmaImage = replacePrmaImage;
window.savePrma         = savePrma;
window.deletePrmaItem   = deletePrmaItem;

const prmaDz = document.getElementById('prmaImagePreview');
if (prmaDz) {
  prmaDz.addEventListener('dragover', e => { e.preventDefault(); prmaDz.classList.add('drag-over'); });
  prmaDz.addEventListener('dragleave', () => prmaDz.classList.remove('drag-over'));
  prmaDz.addEventListener('drop', e => {
    e.preventDefault(); prmaDz.classList.remove('drag-over');
    if (e.dataTransfer.files && e.dataTransfer.files.length) previewPrmaImages(e.dataTransfer.files);
  });
}


// ============================================================
// HERO BACKGROUND
// ============================================================
let heroPendingBase64 = null;

async function loadHeroPreview() {
  try {
    const snap = await getDoc(doc(db, 'panorama', 'hero_bg'));
    if (snap.exists() && snap.data().base64) {
      document.getElementById('heroPreviewImg').src = snap.data().base64;
    }
  } catch (e) { /* silent */ }
}

async function handleHeroFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  showToast('⏳ Memproses...', 15000);
  heroPendingBase64 = await compressToBase64(file, 3000, 0.85);
  document.getElementById('heroPreviewImg').src = heroPendingBase64;
  showToast('📷 Foto dipilih — klik Simpan');
}

async function saveHeroBg() {
  if (!heroPendingBase64) { showToast('⚠ Pilih foto dulu!'); return; }
  try {
    await setDoc(doc(db, 'panorama', 'hero_bg'), { base64: heroPendingBase64 });
    showToast('✅ Background hero disimpan!');
  } catch (e) { showToast('⚠ ' + e.message); }
}

async function resetHeroBg() {
  try {
    await deleteDoc(doc(db, 'panorama', 'hero_bg'));
    heroPendingBase64 = null;
    document.getElementById('heroPreviewImg').src = '../images/hero-360.png';
    document.getElementById('heroFileInput').value = '';
    showToast('↩ Background direset ke default');
  } catch (e) { showToast('⚠ ' + e.message); }
}

document.getElementById('heroFileInput')
  .addEventListener('change', e => handleHeroFile(e.target.files[0]));

// Drag & drop — hero
const ha = document.getElementById('heroUploadArea');
ha.addEventListener('dragover', e => { e.preventDefault(); ha.classList.add('drag-over'); });
ha.addEventListener('dragleave', ()  => ha.classList.remove('drag-over'));
ha.addEventListener('drop', e => {
  e.preventDefault(); ha.classList.remove('drag-over');
  handleHeroFile(e.dataTransfer.files[0]);
});

window.saveHeroBg  = saveHeroBg;
window.resetHeroBg = resetHeroBg;


// ============================================================
// PANORAMA — Chunked Base64 di Firestore
// Firestore max 1MB/doc → pecah jadi chunk 700KB
// ============================================================
const CHUNK_SIZE = 700_000; // 700 KB per chunk

const panoLocations = [
  { name: 'Ruang Utama (Mihrab)', key: 'pano_0' },
  { name: 'Aula & Selasar',       key: 'pano_1' },
  { name: 'Halaman & Taman',      key: 'pano_2' },
  { name: 'Menara & Kubah',       key: 'pano_3' },
];

let currentPanoLoc   = 0;
let panoPendingBase64 = {};
let panoLoadedBase64  = {};
let panoViewer        = null;

async function savePanoChunked(key, base64) {
  const chunks = [];
  for (let i = 0; i < base64.length; i += CHUNK_SIZE) {
    chunks.push(base64.slice(i, i + CHUNK_SIZE));
  }
  // Store metadata
  await setDoc(doc(db, 'panorama', key), { chunks: chunks.length, updatedAt: Date.now() });
  // Store each chunk as a sub-document
  await Promise.all(
    chunks.map((chunk, i) =>
      setDoc(doc(db, 'panorama_chunks', key + '_' + i), { data: chunk, index: i })
    )
  );
}

async function loadPanoChunked(key) {
  const meta = await getDoc(doc(db, 'panorama', key));
  if (!meta.exists()) return null;
  const numChunks = meta.data().chunks;
  if (!numChunks) return meta.data().base64 || null; // fallback: old format
  const chunkDocs = await Promise.all(
    Array.from({ length: numChunks }, (_, i) =>
      getDoc(doc(db, 'panorama_chunks', key + '_' + i))
    )
  );
  return chunkDocs.map(d => d.exists() ? d.data().data : '').join('');
}

async function deletePanoChunked(key) {
  const meta = await getDoc(doc(db, 'panorama', key));
  if (meta.exists()) {
    const numChunks = meta.data().chunks || 0;
    await Promise.all(
      Array.from({ length: numChunks }, (_, i) =>
        deleteDoc(doc(db, 'panorama_chunks', key + '_' + i))
      )
    );
  }
  await deleteDoc(doc(db, 'panorama', key));
}

async function loadAllPanoFromDB() {
  for (let i = 0; i < panoLocations.length; i++) {
    try {
      const b64 = await loadPanoChunked(panoLocations[i].key);
      if (isPanoramaImage(b64)) panoLoadedBase64[i] = b64;
    } catch (e) { /* silent */ }
  }
}

function initPanoPreview() {
  const src = panoPendingBase64[currentPanoLoc] || panoLoadedBase64[currentPanoLoc] || '../images/hero-360.png';
  const box = document.getElementById('panoPreviewBox');
  box.innerHTML = '';
  if (panoViewer) { try { panoViewer.destroy(); } catch (e) {} panoViewer = null; }
  panoViewer = pannellum.viewer('panoPreviewBox', {
    type:         'equirectangular',
    panorama:     src,
    autoLoad:     true,
    autoRotate:   -2,
    showControls: true,
    hfov:         100
  });
}

function selectPanoLoc(idx, el) {
  currentPanoLoc = idx;
  document.querySelectorAll('.loc-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  initPanoPreview();
}

async function handlePanoFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  showToast('⏳ Memproses foto 360°...', 30000);
  panoPendingBase64[currentPanoLoc] = await compressToBase64(file, 3000, 0.75);
  initPanoPreview();
  showToast('📸 Foto dipilih — klik Simpan');
}

async function savePano() {
  const base64 = panoPendingBase64[currentPanoLoc];
  if (!base64) { showToast('⚠ Belum ada foto!'); return; }
  const key = panoLocations[currentPanoLoc].key;
  showToast('⏳ Menyimpan foto panorama...', 60000);
  try {
    await savePanoChunked(key, base64);
    panoLoadedBase64[currentPanoLoc] = base64;
    showToast('✅ Foto "' + panoLocations[currentPanoLoc].name + '" disimpan!');
  } catch (e) { showToast('⚠ Gagal simpan: ' + e.message); }
}

async function resetPano() {
  const key = panoLocations[currentPanoLoc].key;
  try {
    await deletePanoChunked(key);
    delete panoPendingBase64[currentPanoLoc];
    delete panoLoadedBase64[currentPanoLoc];
    document.getElementById('panoFileInput').value = '';
    initPanoPreview();
    showToast('↩ Foto "' + panoLocations[currentPanoLoc].name + '" direset');
  } catch (e) { showToast('⚠ ' + e.message); }
}

document.getElementById('panoFileInput')
  .addEventListener('change', e => handlePanoFile(e.target.files[0]));

// Drag & drop — panorama
const pa = document.getElementById('panoUploadArea');
pa.addEventListener('dragover', e => { e.preventDefault(); pa.classList.add('drag-over'); });
pa.addEventListener('dragleave', ()  => pa.classList.remove('drag-over'));
pa.addEventListener('drop', e => {
  e.preventDefault(); pa.classList.remove('drag-over');
  handlePanoFile(e.dataTransfer.files[0]);
});

window.selectPanoLoc = selectPanoLoc;
window.savePano      = savePano;
window.resetPano     = resetPano;


// ============================================================
// SETTINGS - Akun Firebase
// ============================================================
document.getElementById('adminEmail').textContent = admin.email || '—';
const resetPasswordButton = document.getElementById('resetAdminPassword');
resetPasswordButton.disabled = !admin.email;
resetPasswordButton.addEventListener('click', async () => {
  resetPasswordButton.disabled = true;
  try {
    await sendPasswordResetEmail(auth, admin.email);
    showToast('Tautan reset password telah dikirim. Periksa kotak masuk email.');
  } catch {
    showToast('Gagal mengirim tautan reset password. Coba lagi nanti.');
  } finally {
    resetPasswordButton.disabled = false;
  }
});

// ============================================================
// QUOTES OF THE DAY
// ============================================================
const HARI_KEYS = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
let quotesData = {};

async function loadQuotes() {
  try {
    const snap = await getDoc(doc(db, 'quotes_of_day', 'quotes'));
    quotesData = snap.exists() ? snap.data() : {};
    renderQuotesDayList();
    updateQuotesPreview();
  } catch (e) { showToast('⚠ Gagal memuat quotes: ' + e.message); }
}

function renderQuotesDayList() {
  const container = document.getElementById('quotesDayList');
  if (!container) return;
  const todayHari = HARI_KEYS[new Date().getDay()];
  container.innerHTML = '';

  HARI_KEYS.forEach(hari => {
    const q = quotesData[hari] || { text: '', source: '' };
    const isToday = hari === todayHari;

    const wrapper = document.createElement('div');
    wrapper.style.cssText = `border:1px solid ${isToday ? 'rgba(201,168,76,0.45)' : 'var(--border)'};border-radius:12px;padding:16px 18px;background:${isToday ? 'rgba(201,168,76,0.05)' : 'rgba(255,255,255,0.02)'}`;

    const headerRow = document.createElement('div');
    headerRow.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:12px';
    const dayBadge = document.createElement('span');
    dayBadge.className = 'hari-badge';
    dayBadge.textContent = hari;
    headerRow.appendChild(dayBadge);
    if (isToday) {
      const todayTag = document.createElement('span');
      todayTag.style.cssText = 'font-size:11px;color:var(--gold);background:rgba(201,168,76,0.15);padding:3px 10px;border-radius:10px';
      todayTag.textContent = '📅 Hari Ini';
      headerRow.appendChild(todayTag);
    }
    wrapper.appendChild(headerRow);

    const textGroup = document.createElement('div');
    textGroup.className = 'form-group';
    textGroup.style.marginBottom = '10px';
    const textLabel = document.createElement('label');
    textLabel.textContent = 'Text Quotes *';
    const textarea = document.createElement('textarea');
    textarea.id = 'quoteText_' + hari;
    textarea.rows = 3;
    textarea.placeholder = 'Tulis quotes islami untuk hari ' + hari + '...';
    textarea.style.minHeight = '80px';
    textarea.value = q.text || '';
    textGroup.appendChild(textLabel);
    textGroup.appendChild(textarea);
    wrapper.appendChild(textGroup);

    const srcGroup = document.createElement('div');
    srcGroup.className = 'form-group';
    srcGroup.style.margin = '0';
    const srcLabel = document.createElement('label');
    srcLabel.textContent = 'Sumber (Ayat / Hadits)';
    const srcInput = document.createElement('input');
    srcInput.type = 'text';
    srcInput.id = 'quoteSource_' + hari;
    srcInput.value = q.source || '';
    srcInput.placeholder = 'mis. QS. Al-Insyirah: 6 / HR. Bukhari';
    srcGroup.appendChild(srcLabel);
    srcGroup.appendChild(srcInput);
    wrapper.appendChild(srcGroup);

    container.appendChild(wrapper);
  });
}

function setQuotePreviewHTML(el, text) {
  if (!el) return;
  const safe = text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  el.innerHTML = safe.replace(/\n/g, '<br>');
}

function updateQuotesPreview() {
  const todayHari = HARI_KEYS[new Date().getDay()];
  const q = quotesData[todayHari] || { text: '', source: '' };
  const previewText = document.getElementById('quotesPreviewText');
  const previewSrc  = document.getElementById('quotesPreviewSource');
  if (q.text) {
    setQuotePreviewHTML(previewText, `"${q.text}"`);
  } else if (previewText) {
    previewText.textContent = '(Belum ada quote untuk hari ini)';
  }
  if (previewSrc) previewSrc.textContent = q.source ? `— ${q.source}` : '';
}

async function saveQuotes() {
  const data = {};
  let filledCount = 0;
  for (const hari of HARI_KEYS) {
    const textEl   = document.getElementById('quoteText_'   + hari);
    const sourceEl = document.getElementById('quoteSource_' + hari);
    const text   = textEl   ? textEl.value.trim()   : '';
    const source = sourceEl ? sourceEl.value.trim() : '';
    data[hari] = { text, source };
    if (text) filledCount++;
  }
  try {
    await setDoc(doc(db, 'quotes_of_day', 'quotes'), data);
    quotesData = data;
    updateQuotesPreview();
    updateDashboardStats();
    showToast(`✅ ${filledCount}/7 quotes berhasil disimpan!`);
  } catch (e) { showToast('⚠ Gagal simpan: ' + e.message); }
}

window.saveQuotes = saveQuotes;


// ============================================================
// CLOCK
// ============================================================
function updateAdminClock() {
  const now     = new Date();
  const dateStr = now.toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const clockEl = document.getElementById('adminClock');
  if (clockEl) {
    clockEl.innerHTML = `<div>${dateStr}</div><div style="font-size:1.5rem;color:#fff;font-weight:700">${timeStr}</div>`;
  }
  document.querySelectorAll('.last-updated').forEach(el => {
    el.innerText = `${dateStr} | ${timeStr}`;
  });
}
setInterval(updateAdminClock, 1000);
updateAdminClock();


// ============================================================
// INIT
// ============================================================
sessionStatus.removeAttribute('data-admin-loading');
sessionStatus.textContent = '';
document.body.classList.remove('auth-pending');
(async () => {
  await loadAllPanoFromDB();
  await loadHeroPreview();
  await updateDashboardStats();
})();
}
