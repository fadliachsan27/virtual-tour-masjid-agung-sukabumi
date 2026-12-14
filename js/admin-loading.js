(function () {
  var status = document.querySelector('[data-admin-loading]');
  var entry = document.querySelector('[data-admin-entry]');
  if (!status || !entry) return;

  var initialText = status.textContent;
  entry.addEventListener('error', function () {
    if (status.textContent === initialText) {
      status.textContent = 'Layanan admin gagal dimuat. Muat ulang halaman untuk mencoba lagi.';
    }
  });
  window.setTimeout(function () {
    if (status.textContent === initialText) {
      status.textContent = 'Pemeriksaan sesi terlalu lama. Periksa koneksi atau muat ulang halaman.';
    }
  }, 12000);
})();
