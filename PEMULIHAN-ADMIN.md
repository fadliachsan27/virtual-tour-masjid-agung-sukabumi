# Pemulihan login admin

Proyek ini memublikasikan file web ke Hostinger lewat workflow GitHub Actions saat branch `main` diperbarui. Aturan Firestore dipublikasikan langsung ke Firebase secara terpisah.

1. Buka [Firestore Rules proyek](https://console.firebase.google.com/project/vt-masjid-agung-sukabumi/firestore/rules). Publikasikan seluruh isi [firestore.rules](firestore.rules) untuk segera memblokir perubahan data oleh pengunjung dan menutup akses web ke kredensial lama. Panel admin lama akan berhenti berfungsi saat aturan ini aktif.
2. Di **Authentication → Sign-in method**, aktifkan **Email/Password**. Untuk username `prmaSukabumi`, formulir menggunakan `prmasukabumi@prmakotasukabumi.com`. Buat kotak masuk atau alias di alamat tersebut agar tautan reset password bisa diterima. Di **Authentication → Users → Add user**, buat akun itu dengan password baru yang unik dan salin UID-nya.
3. Di **Firestore Database → Data**, tambahkan dokumen di koleksi `admin_roles`. Gunakan UID tadi sebagai ID dokumen. Tambahkan field `active` bertipe **boolean** dengan nilai `true`. Akun tanpa dokumen aktif tidak bisa mengubah konten. Untuk mencabut izin, ubah `active` menjadi `false` dari konsol Firebase.
4. Setelah akun baru memiliki izin admin, publikasikan perubahan web ke Hostinger. Di `/admin/login.html`, masukkan username `prmaSukabumi` dan password akun Firebase tersebut. Periksa dashboard dan logout, lalu buka beranda dan galeri tanpa sesi admin.
5. Hapus dokumen lama `admin_settings/credentials` dari konsol Firestore. Ganti password lama di layanan lain jika pernah dipakai ulang. Jika ada akun Firebase Authentication yang diduga diambil alih, nonaktifkan izin adminnya dan cabut sesi lewat Firebase Admin SDK. Tinjau isi situs dan data Firestore untuk melihat perubahan asing sebelum memulihkan konten dari sumber tepercaya.

Panduan Firebase untuk [publikasi Security Rules](https://firebase.google.com/docs/firestore/security/get-started), [login Email/Password](https://firebase.google.com/docs/auth/web/password-auth), dan [pencabutan sesi](https://firebase.google.com/docs/auth/admin/manage-sessions).
