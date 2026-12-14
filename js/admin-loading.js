(function () {
  var status = document.querySelector('[data-admin-loading]');
  var entry = document.querySelector('[data-admin-entry]');
  if (!status || !entry) return;

  entry.addEventListener('error', function () {
    if (status.hasAttribute('data-admin-loading') && !status.textContent) {
      status.textContent = 'Layanan admin gagal dimuat. Muat ulang halaman untuk mencoba lagi.';
    }
  });
  window.setTimeout(function () {
    if (status.hasAttribute('data-admin-loading') && !status.textContent) {
      status.textContent = 'Pemeriksaan sesi terlalu lama. Periksa koneksi atau muat ulang halaman.';
    }
  }, 12000);
})();
