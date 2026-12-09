# İmalat Kontrol – Web (iPhone + Android)

Tarayıcıda çalışan, ana ekrana eklenebilen (PWA) sürüm. Android uygulamasıyla aynı Google E-Tablo'ya bağlanır.

- Kurulum (iPhone): bağlantı linkini Safari'de açın → Paylaş → **Ana Ekrana Ekle**.
- Kurulum (Android): Chrome → ⋮ → **Ana ekrana ekle**.
- Bağlantı bilgisi koda gömülü değildir; paylaşım linkiyle gelir ve sadece o telefonda saklanır.

Dosyalar: `index.html`, `app.js` (tüm ekranlar), `styles.css`, `sw.js` (çevrimdışı), `manifest.webmanifest`, `icons/`.

## Excel'den toplu imalat listesi

`sablon/Imalat_Listesi_Sablonu.xlsx` şablonuna liste yapıştırılır; uygulamada (Yönetici) Projeler ekranındaki ⇪ ile yüklenir.
Excel okuma: SheetJS (`lib/xlsx.full.min.js`, Apache-2.0), sadece bu ekran açılınca yüklenir.
