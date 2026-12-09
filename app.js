/* İmalat Kontrol – web uygulaması (PWA). iPhone ve Android tarayıcıda çalışır.
 * Veri: Google E-Tablo'daki Apps Script web uygulaması (Android uygulamasıyla aynı).
 * Bağlantı bilgisi koda gömülü değildir; paylaşım linkiyle gelir ve telefonda saklanır. */
'use strict';

const SURUM = '1.3';

// ------------------------------------------------------------------ kontrol adımları
const TURLER = [
  ['DC-BW', 'Kaynak Öncesi Ölçü Kontrolü', 'Dimensional Check Before Welding'],
  ['DC-AW', 'Kaynak Sonrası Ölçü Kontrol', 'Dimensional Check After Welding'],
  ['TE', 'Deneme Kurulumu Kontrolü', 'Trial Erection Inspection'],
  ['MI', 'Talaşlı İmalat Kontrolü', 'Machining Inspection'],
  ['MC', 'Mekanik Temizlik Kontrolü', 'Mechanical Cleaning Check'],
  ['VT', 'Görsel Muayene', 'Visual Testing'],
  ['MT', 'Manyetik Partikül Test', 'Magnetic Particle Testing'],
  ['PT', 'Penetrant Test', 'Liquid Penetrant Testing'],
  ['UT', 'Ultrasonik Test', 'Ultrasonic Testing'],
  ['RT', 'Radyografik Test', 'Radiographic Testing'],
  ['FT', 'Fonksiyon Testi', 'Functional Testing'],
  ['LT', 'Kaçak & Basınç Testi', 'Leak & Pressure Test'],
  ['RC', 'Boya / Galvaniz Sevk Onayı', 'Release to Coating']
].map(([kod, ad, en]) => ({ kod, ad, en }));

const turBul = s => {
  const t = String(s || '').trim().toLocaleLowerCase('tr');
  return t ? TURLER.find(x => [x.kod, x.ad, x.en].some(v => v.toLocaleLowerCase('tr') === t)) : null;
};
const gerekliler = hucre => {
  const secili = new Set(String(hucre || '').split(/[,;\n]/).map(turBul).filter(Boolean));
  return secili.size ? TURLER.filter(t => secili.has(t)) : TURLER;
};
const kodlar = liste => TURLER.filter(t => liste.includes(t)).map(t => t.kod).join(', ');

const DURUMLAR = ['Uygun', 'Uygun Değil', 'Beklemede'];
const durumSinif = d => ({ 'Uygun': 'r-uygun', 'Uygun Değil': 'r-uygun-degil', 'Beklemede': 'r-beklemede' }[d] || 'r-yok');
const ROLLER = [['', 'Sınıflandırılmamış'], ['İmalatçı', 'İmalatçı'], ['Kalite', 'Kalite']];

// ------------------------------------------------------------------ küçük yardımcılar
const $ = s => document.querySelector(s);
const kacis = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sakla = (k, v) => { try { localStorage.setItem('ik_' + k, JSON.stringify(v)); } catch (e) { console.warn(e); } };
const oku = (k, v) => { try { const x = localStorage.getItem('ik_' + k); return x == null ? v : JSON.parse(x); } catch (e) { return v; } };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const iki = n => String(n).padStart(2, '0');
const bugun = () => { const d = new Date(); return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`; };
const simdi = () => { const d = new Date(); return `${bugun()} ${iki(d.getHours())}:${iki(d.getMinutes())}`; };
/** "2026-12-09", "09.12.2026", "9.12.2026 10:00" → sıralanabilir "2026-12-09 10:00" */
const tarihAnahtar = s => {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return `${m[1]}-${iki(m[2])}-${iki(m[3])} ${iki(m[4] || 0)}:${m[5] || '00'}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) return `${m[3]}-${iki(m[2])}-${iki(m[1])} ${iki(m[4] || 0)}:${m[5] || '00'}`;
  return s;
};
const tarihYaz = s => { const k = tarihAnahtar(s); const m = k.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}.${m[2]}.${m[1]}` : s; };

function bildir(mesaj, sure = 2600) {
  const b = $('#bildirim'); b.textContent = mesaj; b.hidden = false;
  clearTimeout(bildir.t); bildir.t = setTimeout(() => b.hidden = true, sure);
}

// ------------------------------------------------------------------ durum
const ayar = Object.assign({ adres: '', anahtar: '', ad: '', cihaz: '' }, oku('ayar', {}));
if (!ayar.cihaz) { ayar.cihaz = uuid(); sakla('ayar', ayar); }
let veri = oku('veri', { assemblyler: [], kontroller: [], projeler: [], kullanicilar: null, zaman: null });
veri.davetler ||= [];
let gorulenDavet = oku('gorulenDavet', null);   // bildirim gösterilmiş davet kimlikleri (null: ilk açılış)
let ben = oku('ben', { ad: '', rol: '', yonetici: false, admin: false });
let bekleyen = oku('bekleyen', []);           // E-Tablo'ya gönderilmemiş kontroller
let senk = { calisiyor: false, hata: null };
const bagli = () => (/^https:\/\//.test(ayar.adres) || /^http:\/\/localhost/.test(ayar.adres)) && !!ayar.anahtar;

// ------------------------------------------------------------------ bağlantı linki
/** ?b=base64(JSON) | …/exec?baglan=ANAHTAR | imalatkontrol://baglan?adres=&anahtar= */
function baglantiCoz(metin) {
  metin = String(metin || '');
  try {
    const u = new URL(metin.match(/https?:\/\/\S+/)?.[0] || metin);
    const b = u.searchParams.get('b');
    if (b) { const j = JSON.parse(decodeURIComponent(escape(atob(b.replace(/-/g, '+').replace(/_/g, '/'))))); if (j.a && j.k) return { adres: j.a, anahtar: j.k }; }
  } catch (e) { /* geç */ }
  let m = metin.match(/(https:\/\/script\.google\.com\/\S+?\/exec)\?(?:\S*&)?baglan=([^\s&#]+)/);
  if (m) return { adres: m[1], anahtar: decodeURIComponent(m[2]) };
  m = metin.match(/imalatkontrol:\/\/baglan\?(\S+)/);
  if (m) { const p = new URLSearchParams(m[1]); if (p.get('adres') && p.get('anahtar')) return { adres: p.get('adres'), anahtar: p.get('anahtar') }; }
  return null;
}
function paylasimLinki() {
  const b = btoa(unescape(encodeURIComponent(JSON.stringify({ a: ayar.adres, k: ayar.anahtar }))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return location.origin + location.pathname + '?b=' + b;
}
function baglantiUygula(b) {
  ayar.adres = b.adres.trim(); ayar.anahtar = b.anahtar.trim(); sakla('ayar', ayar);
}
// Adres çubuğundaki bağlantıyı al (link ile açılış veya ana ekrana eklenmiş linkten açılış)
{ const b = baglantiCoz(location.href); if (b) baglantiUygula(b); }

// ------------------------------------------------------------------ sunucu
async function istek(veriGovde) {
  const r = await fetch(ayar.adres, {
    method: veriGovde ? 'POST' : 'GET',
    headers: veriGovde ? { 'Content-Type': 'text/plain;charset=utf-8' } : undefined,
    body: veriGovde ? JSON.stringify(Object.assign({ anahtar: ayar.anahtar, cihaz: ayar.cihaz }, veriGovde)) : undefined
  });
  if (!r.ok) throw new Error('Bağlantı hatası (' + r.status + ')');
  let j;
  try { j = await r.json(); } catch (e) { throw new Error('Beklenmeyen cevap; bağlantı linkini kontrol edin'); }
  if (j.hata) throw new Error(j.hata);
  return j;
}
const islem = (ad, alanlar) => istek(Object.assign({ islem: ad }, alanlar));
async function oku_(surum) {
  const u = ayar.adres + '?anahtar=' + encodeURIComponent(ayar.anahtar) + '&cihaz=' + encodeURIComponent(ayar.cihaz) +
    (ayar.ad ? '&ad=' + encodeURIComponent(ayar.ad) : '') + (surum ? '&surum=' + encodeURIComponent(surum) : '');
  const r = await fetch(u);
  if (!r.ok) throw new Error('Bağlantı hatası (' + r.status + ')');
  const j = await r.json();
  if (j.hata) throw new Error(j.hata);
  return j;
}

/** Tablo (başlık + satırlar) → nesne listesi */
const nesneler = t => {
  if (!t || t.length < 1) return [];
  const b = t[0].map(x => String(x).trim());
  return t.slice(1).filter(r => r.some(x => String(x).trim())).map(r => {
    const o = {}; b.forEach((h, i) => o[h] = String(r[i] ?? '').trim()); return o;
  });
};

// ------------------------------------------------------------------ fotoğraf kuyruğu (IndexedDB)
const vt = new Promise((ok, red) => {
  const r = indexedDB.open('imalatkontrol', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('fotolar', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => red(r.error);
});
async function fotoKuyruk(kip, fn) {
  const db = await vt;
  return new Promise((ok, red) => {
    const tx = db.transaction('fotolar', kip); const st = tx.objectStore('fotolar');
    const r = fn(st); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => red(tx.error);
  });
}
const bekleyenFotolar = () => fotoKuyruk('readonly', st => st.getAll());

/** Fotoğrafı küçültür: tam boy (en uzun kenar 1920) ve küçük resim (320) — base64 JPEG */
async function fotoHazirla(dosya) {
  const url = URL.createObjectURL(dosya);
  try {
    const img = await new Promise((ok, red) => { const i = new Image(); i.onload = () => ok(i); i.onerror = red; i.src = url; });
    const ciz = (boy, kalite) => {
      const o = Math.min(1, boy / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * o); c.height = Math.round(img.naturalHeight * o);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', kalite).split(',')[1];
    };
    return { veri: ciz(1920, 0.82), kucuk: ciz(320, 0.7) };
  } finally { URL.revokeObjectURL(url); }
}

// ------------------------------------------------------------------ senkronizasyon
/** sessiz: arka plan eşitlemesi (sürüm aynıysa tablolar inmez); ↻ düğmesi her şeyi yeniden indirir */
async function senkronize(sessiz) {
  if (!bagli() || senk.calisiyor) return;
  senk.calisiyor = true; senk.hata = null; ciz();
  try {
    // 1) Bekleyen kontrolleri gönder (aynı Kayıt ID ikinci kez yazılmaz)
    if (bekleyen.length) {
      const gidecek = bekleyen.slice();
      await islem('kontrolEkle', { kontroller: gidecek });
      const ids = new Set(gidecek.map(k => k['Kayıt ID']));
      bekleyen = bekleyen.filter(k => !ids.has(k['Kayıt ID'])); sakla('bekleyen', bekleyen);
    }
    // 3) Bekleyen fotoğrafları yükle (fotoğraf hatası veri eşitlemesini durdurmaz)
    try {
      for (const f of await bekleyenFotolar()) {
        await islem('fotoYukle', { projeNo: f.projeNo, assemblyNo: f.assemblyNo, dosyaAdi: f.dosyaAdi, veri: f.veri, kucuk: f.kucuk });
        await fotoKuyruk('readwrite', st => st.delete(f.id));
        fotoOnbellek.delete(f.projeNo + '|' + f.assemblyNo);
      }
    } catch (e) { console.warn('Fotoğraf yüklenemedi, sonra tekrar denenecek:', e); }
    // 4) Güncel verileri al (sürüm aynıysa sunucu "değişmedi" der; 10 dakikada bir tam okunur)
    const tam = !sessiz || !veri.surum || Date.now() - (veri.tamZaman || 0) > 600000;
    const j = await oku_(tam ? '' : veri.surum);
    if (j.ben) { ben = j.ben; sakla('ben', ben); }
    if (j.degismedi) { veri.zaman = simdi(); sakla('veri', veri); }
    else {
      veri = {
        assemblyler: nesneler(j.assemblyler), kontroller: nesneler(j.kontroller), projeler: nesneler(j.projeler),
        kullanicilar: j.kullanicilar ? nesneler(j.kullanicilar) : null, davetler: nesneler(j.davetler), zaman: simdi(),
        surum: j.surum || '', tamZaman: Date.now()
      };
      sakla('veri', veri);
      davetBildir();
    }
    pushYenile();
  } catch (e) {
    senk.hata = e.message || String(e);
    if (!sessiz) bildir('Eşitleme olmadı: ' + senk.hata, 4000);
  } finally {
    senk.calisiyor = false; ciz();
  }
}
window.addEventListener('online', () => senkronize(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) senkronize(true); });
// Uygulama açıkken 2 dakikada bir yeni davet / kontrol var mı bakılır
setInterval(() => { if (!document.hidden && navigator.onLine) senkronize(true); }, 60000);

// ------------------------------------------------------------------ kontrol davetleri
/** Telefonda girilmiş ama henüz gönderilmemiş sonuçlu kontrol daveti fiilen kapatır */
const yereldeKapandi = d => bekleyen.some(k => k['Proje No'] === d['Proje No'] && k['Assembly No'] === d['Assembly No'] &&
  turBul(k['Kontrol Türü'])?.ad === turBul(d['Kontrol Türü'])?.ad && (k['Durum'] === 'Uygun' || k['Durum'] === 'Uygun Değil'));
const acikDavetler = () => (veri.davetler || []).filter(d => d['Durum'] === 'Bekliyor' && !yereldeKapandi(d))
  .sort((x, y) => (x['Davet Zamanı'] || '').localeCompare(y['Davet Zamanı'] || ''));
const davetBul = (p, a, turAd) => acikDavetler().find(d => d['Proje No'] === p && d['Assembly No'] === a && turBul(d['Kontrol Türü'])?.ad === turAd);
const kaliteMi = () => ben.rol === 'Kalite';
/** Rol yetkileri: Kalite kontrol girer, İmalatçı davet eder, Admin ikisini de yapar */
const yetki = () => ({ kontrol: ben.admin || ben.rol === 'Kalite', davet: ben.admin || ben.rol === 'İmalatçı', rolYok: !ben.admin && !ben.rol });
const rolRozeti = () => ben.rol === 'Kalite' ? '<span class="rol">KALİTE</span>' : ben.rol === 'İmalatçı' ? '<span class="rol imalatci">İMALATÇI</span>'
  : ben.admin ? '<span class="rol">ADMİN</span>' : '<span class="rol yok">ROL YOK</span>';

// ------------------------------------------------------------------ anlık bildirim (Firebase Cloud Messaging)
const FIREBASE = {
  apiKey: 'AIzaSyDdh4C-F6eAkvGaqclD1Kx2R2E8Gs3tLD8', authDomain: 'imalat-kontrol.firebaseapp.com', projectId: 'imalat-kontrol',
  storageBucket: 'imalat-kontrol.firebasestorage.app', messagingSenderId: '201296994690', appId: '1:201296994690:web:4cd2e28cebc323b7556f9b'
};
const VAPID = 'BPsFFu_j1QsUBFBwrx0X7nAH8I-8aE_IBYWnBpIAmAd9eUOxFL6CMSJQrDhoV2dAjroPcmHlWnZoKKWrmOfxFLw';
const pushDestek = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
const anaEkranda = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const pushAktif = () => !!ayar.pushImza && Notification?.permission === 'granted';
let firebaseYukleniyor = null;
function betik(src) { return new Promise((ok, red) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = red; document.head.appendChild(s); }); }
async function mesajlasma() {
  firebaseYukleniyor ||= (async () => {
    await betik('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
    await betik('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE);
    const m = firebase.messaging();
    // Uygulama açıkken gelen bildirim: ekranda göster ve verileri tazele
    m.onMessage(p => { bildir('🔔 ' + (p.notification?.title || 'Bildirim') + (p.notification?.body ? ': ' + p.notification.body : ''), 6000); senkronize(true); });
    return m;
  })().catch(e => { firebaseYukleniyor = null; throw e; });
  return firebaseYukleniyor;
}
/** Kullanıcı düğmeye basınca: izin ister, anahtarı alır, sunucuya kaydeder */
async function bildirimleriAc() {
  if (!pushDestek()) throw new Error(iPhone() ? 'iPhone\'da bildirim için uygulamayı ana ekrana ekleyip oradan açın (iOS 16.4 ve üstü)' : 'Bu tarayıcı bildirimleri desteklemiyor');
  if (iPhone() && !anaEkranda()) throw new Error('Önce Safari\'de Paylaş › Ana Ekrana Ekle deyin, sonra uygulamayı ana ekrandan açıp tekrar deneyin');
  const izin = await Notification.requestPermission();
  if (izin !== 'granted') throw new Error('Bildirim izni verilmedi (telefon ayarlarından açabilirsiniz)');
  await tokenKaydet(true);
}
async function tokenKaydet(zorla) {
  const m = await mesajlasma();
  const kayit = await navigator.serviceWorker.ready;
  const token = await m.getToken({ vapidKey: VAPID, serviceWorkerRegistration: kayit });
  if (!token) throw new Error('Bildirim anahtarı alınamadı');
  const imza = token + '|' + ayar.cihaz + '|' + ayar.adres;
  if (!zorla && ayar.pushImza === imza) return;
  await islem('tokenKaydet', { token, platform: iPhone() ? 'iphone' : 'web', ad: ayar.ad });
  ayar.pushImza = imza; sakla('ayar', ayar);
}
/** İzin önceden verilmişse anahtarı sessizce tazeler */
function pushYenile() {
  if (pushDestek() && Notification.permission === 'granted' && bagli()) tokenKaydet(false).catch(e => console.warn('Bildirim anahtarı:', e));
}

/** Yeni gelen davetler: Kalite rolündekilere uygulama içi + (izin varsa) sistem bildirimi */
function davetBildir() {
  const acik = acikDavetler();
  const ilk = gorulenDavet === null;
  const gorulen = new Set(gorulenDavet || []);
  const yeni = acik.filter(d => !gorulen.has(d['Davet ID']) && d['Benim'] !== 'Evet');
  gorulenDavet = acik.map(d => d['Davet ID']); sakla('gorulenDavet', gorulenDavet);
  if (ilk || !yeni.length || !(kaliteMi() || ben.admin)) return;
  const baslik = yeni.length === 1 ? 'Kontrol daveti' : yeni.length + ' yeni kontrol daveti';
  const metin = yeni.slice(0, 3).map(d => `${d['Proje No']} / ${d['Assembly No']} • ${d['Kontrol Türü']} (${d['Davet Eden']})`).join('\n');
  bildir('🔔 ' + baslik + ': ' + metin.split('\n')[0], 6000);
  try {
    if (!pushAktif() && 'Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(baslik, { body: metin, icon: 'icons/icon-192.png', tag: 'davet' });
      n.onclick = () => { window.focus(); git('davetler'); n.close(); };
    }
  } catch (e) { console.warn(e); }
}

function davetPenceresi(projeNo, asmNo, secili) {
  const a = imalatBul(projeNo, asmNo); if (!a) return;
  const adimlar = gerekliler(a['Gerekli Kontroller']);
  const son = sonKontroller(kontrolleri(projeNo, asmNo));
  const adaylar = adimlar.filter(t => son[t.ad]?.['Durum'] !== 'Uygun');
  const liste = adaylar.length ? adaylar : adimlar;
  const ilk = liste.find(t => t.ad === secili) || liste.find(t => !davetBul(projeNo, asmNo, t.ad)) || liste[0];
  pencere(`<h2>Kalite'yi davet et</h2>
    <p class="aciklama"><b>${kacis(projeNo)} / ${kacis(asmNo)}</b> — hangi kontrol için hazır?</p>
    <label class="alan">Kontrol adımı</label>
    <select class="girdi" id="dtur">${liste.map(t => `<option ${t === ilk ? 'selected' : ''}>${kacis(t.ad)}</option>`).join('')}</select>
    <div id="dvar"></div>
    <label class="alan">Not (yer, saat vb.)</label><input class="girdi" id="dnot" placeholder="ör. 2. holde, öğleden sonra hazır">
    <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">Vazgeç</button>
      <button class="dugme" type="button" id="dgonder">Davet et</button></div>`,
    (k, kapat) => {
      const goster = () => {
        const d = davetBul(projeNo, asmNo, k.querySelector('#dtur').value);
        k.querySelector('#dvar').innerHTML = d ? `<div class="uyari">Bu adım için zaten davet var: ${kacis(d['Davet Eden'])}, ${kacis(d['Davet Zamanı'])}</div>` : '';
      };
      k.querySelector('#dtur').onchange = goster; goster();
      k.querySelector('#dgonder').onclick = () => {
        const tur = k.querySelector('#dtur').value, not = k.querySelector('#dnot').value.trim();
        kapat();
        sunucuIslemi('Davet gönderildi; Kalite\'ye bildirim gidecek', async () => {
          const r = await islem('davetEt', { projeNo, assemblyNo: asmNo, tur, not, ad: ayar.ad });
          if (r.zatenVar) bildir('Bu adım için zaten davet vardı (' + r.davetEden + ')', 4000);
        });
      };
    });
}

let davetFiltre = null;
function davetlerSayfasi(ic) {
  davetFiltre ||= (ben.rol === 'İmalatçı' && !ben.admin) ? 'benim' : 'acik';
  ustBaslik('Kontrol Bekleyenler', true);
  eylemler([['↻', 'Eşitle', () => senkronize()]]);
  const tum = veri.davetler || [];
  const acik = acikDavetler();
  const filtreler = [['acik', `Bekleyen (${acik.length})`], ['benim', 'Davetlerim'], ['kapali', 'Kapananlar']];
  const liste = davetFiltre === 'acik' ? acik
    : davetFiltre === 'benim' ? tum.filter(d => d['Benim'] === 'Evet').slice().reverse()
      : tum.filter(d => d['Durum'] !== 'Bekliyor' || yereldeKapandi(d)).sort((x, y) => (y['Kapanma Zamanı'] || '').localeCompare(x['Kapanma Zamanı'] || ''));
  const bildirimDugmesi = pushDestek() && Notification.permission === 'default' && !yetki().rolYok;
  ic.innerHTML = `
    ${bildirimDugmesi ? '<button class="dugme sari tam" id="izin" type="button" style="margin:0 0 12px">🔔 Telefona bildirim gelsin</button>' : ''}
    <div class="cipler">${filtreler.map(([d, e]) => `<button class="cip ${d === davetFiltre ? 'secili' : ''}" data-f="${d}">${e}</button>`).join('')}</div>
    ${liste.length ? `<div class="liste">${liste.map(d => {
      const kapandi = d['Durum'] !== 'Bekliyor' || yereldeKapandi(d);
      const durum = d['Durum'] === 'İptal' ? 'İptal edildi' : kapandi ? (d['Sonuç'] || 'Kontrol girildi') : 'Bekliyor';
      return `<div class="satir davet" data-p="${kacis(d['Proje No'])}" data-a="${kacis(d['Assembly No'])}" data-t="${kacis(d['Kontrol Türü'])}">
        <div class="govde"><div class="ana">${kacis(d['Assembly No'])} <span class="soluk">• ${kacis(d['Proje No'])}</span></div>
          <div><b>${kacis(d['Kontrol Türü'])}</b></div>
          <div class="alt">${kacis(d['Davet Eden'])} • ${kacis(d['Davet Zamanı'])}${d['Not'] ? ' • ' + kacis(d['Not']) : ''}</div>
          ${kapandi && d['Kapatan'] ? `<div class="alt">${kacis(d['Kapatan'])} • ${kacis(d['Kapanma Zamanı'])}</div>` : ''}</div>
        <div class="sag"><span class="sonuc ${kapandi ? durumSinif(d['Sonuç']) : 'r-beklemede'}">${kacis(durum)}</span>
          ${!kapandi && (d['Benim'] === 'Evet' || ben.yonetici) ? `<button class="menu" data-iptal="${kacis(d['Davet ID'])}" aria-label="Daveti iptal et">✕</button>` : ''}</div></div>`;
    }).join('')}</div>` : `<div class="bos">${davetFiltre === 'acik' ? 'Bekleyen kontrol daveti yok.' : 'Liste boş.'}</div>`}`;
  ic.querySelectorAll('.cip').forEach(c => c.onclick = () => { davetFiltre = c.dataset.f; davetlerSayfasi(ic); });
  const izin = ic.querySelector('#izin');
  if (izin) izin.onclick = () => bildirimleriAc().then(() => bildir('Bildirimler açıldı ✔')).catch(e => bildir(e.message, 6000)).finally(() => davetlerSayfasi(ic));
  ic.querySelectorAll('.satir.davet').forEach(s => s.onclick = e => {
    if (e.target.dataset.iptal) return onay('Davet iptal edilsin mi?', `${s.dataset.a} • ${s.dataset.t}`, 'İptal et',
      () => sunucuIslemi('Davet iptal edildi', () => islem('davetIptal', { davetId: e.target.dataset.iptal })));
    formTur = turBul(s.dataset.t)?.ad || ''; git('i', s.dataset.p, s.dataset.a);
  });
}

// ------------------------------------------------------------------ veri sorguları
function projeListesi() {
  const m = new Map();
  for (const p of veri.projeler) if (p['Proje No']) m.set(p['Proje No'], { no: p['Proje No'], ad: p['Proje Adı'] || '' });
  for (const a of veri.assemblyler) {
    const no = a['Proje No']; if (!no) continue;
    if (!m.has(no)) m.set(no, { no, ad: a['Proje Adı'] || '' });
    else if (!m.get(no).ad && a['Proje Adı']) m.get(no).ad = a['Proje Adı'];
  }
  return [...m.values()].sort((a, b) => a.no.localeCompare(b.no, 'tr'));
}
const imalatlar = projeNo => veri.assemblyler.filter(a => a['Proje No'] === projeNo && a['Assembly No'])
  .sort((a, b) => a['Assembly No'].localeCompare(b['Assembly No'], 'tr', { numeric: true }));
const imalatBul = (p, a) => veri.assemblyler.find(x => x['Proje No'] === p && x['Assembly No'] === a);
/** Bir imalatın kontrolleri (E-Tablo + telefonda bekleyen), en yeni önce */
function kontrolleri(p, a) {
  const gonderilen = new Set(veri.kontroller.map(k => k['Kayıt ID']));
  const liste = veri.kontroller.filter(k => k['Proje No'] === p && k['Assembly No'] === a)
    .concat(bekleyen.filter(k => k['Proje No'] === p && k['Assembly No'] === a && !gonderilen.has(k['Kayıt ID']))
      .map(k => Object.assign({ _bekliyor: true }, k)));
  return liste.sort((x, y) => (tarihAnahtar(y['Kontrol Tarihi']) + tarihAnahtar(y['Kayıt Zamanı']))
    .localeCompare(tarihAnahtar(x['Kontrol Tarihi']) + tarihAnahtar(x['Kayıt Zamanı'])));
}
/** Her adımın son kontrolü: { tür adı → kontrol } */
function sonKontroller(liste) {
  const s = {};
  for (const k of liste) { const t = turBul(k['Kontrol Türü']); if (t && !s[t.ad]) s[t.ad] = k; } // liste zaten en yeni önce
  return s;
}
function ilerleme(imalat) {
  const adimlar = gerekliler(imalat['Gerekli Kontroller']);
  const son = sonKontroller(kontrolleri(imalat['Proje No'], imalat['Assembly No']));
  const tamam = adimlar.filter(t => son[t.ad]?.['Durum'] === 'Uygun').length;
  const sorunlu = adimlar.some(t => son[t.ad]?.['Durum'] === 'Uygun Değil');
  const baslandi = adimlar.some(t => son[t.ad]);
  return { tamam, toplam: adimlar.length, sorunlu, baslandi, bitti: adimlar.length > 0 && tamam === adimlar.length };
}
const ilerlemeSinif = i => i.sorunlu ? 'r-uygun-degil' : i.bitti ? 'r-uygun' : i.baslandi ? 'r-beklemede' : 'r-yok';

// ------------------------------------------------------------------ pencere (dialog)
function pencere(html, kur) {
  const d = $('#pencere'); $('#pencereIcerik').innerHTML = html;
  if (kur) kur($('#pencereIcerik'), () => d.close());
  if (!d.open) d.showModal();
}
function onay(baslik, metin, dugme, fn) {
  pencere(`<h2>${kacis(baslik)}</h2><p>${kacis(metin)}</p>
    <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">İptal</button>
    <button class="dugme tehlike" id="evet" type="button">${kacis(dugme)}</button></div>`,
    (k, kapat) => k.querySelector('#evet').onclick = () => { kapat(); fn(); });
}
/** Sunucu işlemi + sonuç bildirimi + yenileme */
async function sunucuIslemi(basari, fn) {
  if (!navigator.onLine) return bildir('Bu işlem için internet gerekli');
  $('#ilerleme').hidden = false;
  try { await fn(); bildir(basari); await senkronize(true); } catch (e) { bildir('Olmadı: ' + e.message, 4500); }
  finally { $('#ilerleme').hidden = senk.calisiyor === false; }
}

// ------------------------------------------------------------------ yönlendirme
const rota = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
const git = (...p) => location.hash = '#/' + p.map(encodeURIComponent).join('/');
window.addEventListener('hashchange', () => { ciz(); scrollTo(0, 0); });
$('#geri').onclick = () => history.length > 1 ? history.back() : git();

const ustBaslik = (b, geri) => { $('#baslik').textContent = b; $('#geri').hidden = !geri; };
function eylemler(liste) {
  const e = $('#eylemler'); e.innerHTML = '';
  for (const [ikon, etiket, fn] of liste) {
    const b = document.createElement('button'); b.className = 'ikon'; b.textContent = ikon; b.title = etiket;
    b.setAttribute('aria-label', etiket); b.onclick = fn; e.appendChild(b);
  }
}
function fab(yazi, fn) { const f = $('#fab'); f.hidden = !fn; if (fn) { f.textContent = yazi; f.onclick = fn; } }

function ciz() {
  const [sayfa, a1, a2] = rota();
  $('#ilerleme').hidden = !senk.calisiyor;
  const serit = $('#serit');
  const uyari = !bagli() ? 'Bağlantı kurulmadı — Ayarlar\'dan bağlantı linkini girin'
    : senk.hata ? 'Eşitleme hatası: ' + senk.hata
      : bekleyen.length ? `${bekleyen.length} kontrol E-Tablo'ya gönderilmeyi bekliyor` : '';
  serit.hidden = !uyari; serit.textContent = uyari; serit.className = senk.hata || !bagli() ? '' : 'bilgi';
  serit.onclick = () => bagli() ? senkronize() : git('ayarlar');
  fab('', null);
  const ic = $('#icerik');
  if (sayfa === 'p' && a1) return projeSayfasi(ic, a1);
  if (sayfa === 'i' && a1 && a2) return imalatSayfasi(ic, a1, a2);
  if (sayfa === 'ayarlar') return ayarlarSayfasi(ic);
  if (sayfa === 'admin') return adminSayfasi(ic);
  if (sayfa === 'davetler') return davetlerSayfasi(ic);
  return projelerSayfasi(ic);
}

// ------------------------------------------------------------------ Projeler
let projeArama = '';
function projelerSayfasi(ic) {
  ustBaslik('İmalat Kontrol', false);
  const davetSay = acikDavetler().length;
  eylemler([['🔔' + (davetSay ? ' ' + davetSay : ''), 'Kontrol bekleyenler', () => git('davetler')],
    ...(ben.yonetici ? [['⇪', 'Excel\'den imalat listesi yükle', () => excelPenceresi('')]] : []),
    ...(ben.admin ? [['🛡', 'Admin paneli', () => git('admin')]] : []),
    ['↻', 'Eşitle', () => senkronize()], ['⚙', 'Ayarlar', () => git('ayarlar')]]);
  if (ben.yonetici) fab('+ Proje', projeEklePenceresi);
  const ara = projeArama.toLocaleLowerCase('tr');
  const liste = projeListesi().filter(p => !ara || (p.no + ' ' + p.ad).toLocaleLowerCase('tr').includes(ara));
  const y = yetki(), acik = acikDavetler(), benim = acik.filter(d => d['Benim'] === 'Evet').length;
  const [ozBaslik, ozAlt] = y.rolYok ? ['Rolünüz henüz atanmadı', 'Yöneticiden İmalatçı veya Kalite rolü isteyin. Şimdilik listeleri görebilirsiniz.']
    : (ben.rol === 'Kalite' || (ben.admin && ben.rol !== 'İmalatçı'))
      ? [acik.length ? `${acik.length} kontrol sizi bekliyor` : 'Bekleyen kontrol yok',
         acik[0] ? `En eski: ${acik[0]['Assembly No']} • ${acik[0]['Kontrol Türü']} (${acik[0]['Davet Eden']})` : 'İmalatçılar davet edince burada görünür']
      : [benim ? `${benim} davetiniz Kalite'yi bekliyor` : 'Bekleyen davetiniz yok', 'İmalat hazır olunca imalatı açıp "Kalite\'yi davet et" deyin'];
  const pushOner = bagli() && !y.rolYok && pushDestek() && Notification.permission === 'default';
  ic.innerHTML = `
    <div class="hero"><div class="ust"><div class="selam">${ayar.ad ? 'Merhaba, ' + kacis(ayar.ad.split(' ')[0]) : 'Hoş geldiniz'}</div>${rolRozeti()}</div>
      <div class="ozet ${y.rolYok ? 'pasif' : ''}" id="ozet"><div class="buyuk">${y.rolYok ? 'ℹ️' : '🔔'}</div>
        <div style="flex:1"><b>${kacis(ozBaslik)}</b><div class="kucuk">${kacis(ozAlt)}</div></div>${y.rolYok ? '' : '<div class="buyuk">›</div>'}</div>
      ${pushOner ? '<button class="dugme tam" id="pushAc" type="button" style="margin-top:10px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.45)">🔔 Telefona bildirim gelsin</button>' : ''}</div>
    <input class="ara" id="ara" placeholder="Proje no veya adı ara" value="${kacis(projeArama)}">
    ${liste.length ? liste.map(p => {
      const im = imalatlar(p.no); const bitti = im.filter(a => ilerleme(a).bitti).length;
      const dv = acik.filter(d => d['Proje No'] === p.no).length;
      const oran = im.length ? Math.round(100 * bitti / im.length) : 0;
      return `<div class="proje-kart" data-p="${kacis(p.no)}"><div class="serit"></div><div class="ic">
        <div class="no">${kacis(p.no)}${dv ? `<span class="mini-rozet">🔔 ${dv}</span>` : ''}</div>
        ${p.ad ? `<div class="ad">${kacis(p.ad)}</div>` : ''}
        <div class="cubuk"><i style="width:${oran}%"></i></div>
        <div class="soluk" style="margin-top:4px">${im.length} imalat • ${bitti} tamamlandı</div></div>
        ${ben.yonetici ? `<button class="menu" data-sil="${kacis(p.no)}" aria-label="Seçenekler">⋮</button>` : '<div class="ok">›</div>'}</div>`;
    }).join('') : `<div class="bos">${bagli() ? (projeArama ? 'Eşleşen proje yok.' : 'Henüz proje yok.') : 'Önce Ayarlar\'dan bağlantıyı kurun.'}</div>`}`;
  if (!y.rolYok) ic.querySelector('#ozet').onclick = () => git('davetler');
  ic.querySelector('#pushAc')?.addEventListener('click', () => bildirimleriAc().then(() => { bildir('Bildirimler açıldı ✔'); ciz(); }).catch(e => bildir(e.message, 6000)));
  const a = ic.querySelector('#ara');
  a.oninput = () => { projeArama = a.value; const pos = a.selectionStart; projelerSayfasi(ic); const y = ic.querySelector('#ara'); y.focus(); y.setSelectionRange(pos, pos); };
  ic.querySelectorAll('.proje-kart').forEach(s => s.onclick = e => {
    if (e.target.dataset.sil) return onay(`${e.target.dataset.sil} silinsin mi?`,
      'Proje ve tüm imalat listesi E-Tablo\'dan silinir. Daha önce girilmiş kontrol kayıtları Kontroller sayfasında kalır.', 'Sil',
      () => sunucuIslemi(e.target.dataset.sil + ' silindi', () => islem('projeSil', { projeNo: e.target.dataset.sil })));
    git('p', s.dataset.p);
  });
}
function projeEklePenceresi() {
  pencere(`<h2>Yeni proje</h2>
    <label class="alan">Proje No</label><input class="girdi" id="no" placeholder="ör. 2026-05" required>
    <label class="alan">Proje Adı</label><input class="girdi" id="ad">
    <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">İptal</button><button class="dugme" type="button" id="ekle">Ekle</button></div>`,
    (k, kapat) => k.querySelector('#ekle').onclick = () => {
      const no = k.querySelector('#no').value.trim(); if (!no) return;
      kapat(); sunucuIslemi(no + ' eklendi', () => islem('projeEkle', { projeNo: no, projeAdi: k.querySelector('#ad').value }));
    });
}

// ------------------------------------------------------------------ Excel'den toplu yükleme
const SABLON = 'sablon/Imalat_Listesi_Sablonu.xlsx';
let xlsxYukleniyor = null;
function xlsxKutuphanesi() {
  if (window.XLSX) return Promise.resolve();
  return xlsxYukleniyor ||= new Promise((ok, red) => {
    const s = document.createElement('script');
    s.src = 'lib/xlsx.full.min.js';
    s.onload = ok; s.onerror = () => { xlsxYukleniyor = null; red(new Error('Excel okuyucu yüklenemedi (internet?)')); };
    document.head.appendChild(s);
  });
}
const basNorm = s => String(s ?? '').toLocaleLowerCase('tr').replace(/̇/g, '').replace(/ı/g, 'i')
  .replace(/[._:]/g, ' ').replace(/\s+/g, ' ').trim();
const SUTUNLAR = {
  proje: ['proje no', 'proje', 'project no', 'project'],
  projeAdi: ['proje adi', 'project name'],
  assembly: ['assembly no', 'assembly', 'assy no', 'assy', 'imalat no', 'poz no', 'parca no', 'mark no'],
  tanim: ['tanim', 'aciklama', 'description', 'desc'],
  adet: ['adet', 'miktar', 'qty', 'quantity', 'pcs'],
  gerekli: ['gerekli kontroller', 'kontroller', 'gerekli kontrol adimlari']
};
const isaretli = v => { const t = basNorm(v); return !!t && !['0', 'hayir', 'yok', '-', 'no', 'false', 'h'].includes(t); };
const tarihGibi = v => /^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v) || /^[a-zçğıöşü]{3}-\d{2}$/i.test(v);

/** Excel çalışma kitabından imalat satırlarını çıkarır */
function excelCoz(wb, varsayilanProje, varsayilanAd) {
  const adaylar = [...wb.SheetNames].sort((a, b) => (b === 'İmalat Listesi') - (a === 'İmalat Listesi'));
  for (const ad of adaylar) {
    const t = XLSX.utils.sheet_to_json(wb.Sheets[ad], { header: 1, raw: false, defval: '' });
    const bi = t.slice(0, 25).findIndex(r => r.some(h => SUTUNLAR.assembly.includes(basNorm(h))));
    if (bi < 0) continue;
    const bas = t[bi].map(basNorm), kol = {};
    for (const [k, adlar] of Object.entries(SUTUNLAR)) { const i = bas.findIndex(h => adlar.includes(h)); if (i >= 0) kol[k] = i; }
    const adimKol = t[bi].map((h, i) => [turBul(h), i]).filter(([tr]) => tr);
    const satirlar = [], uyarilar = [];
    let proje = varsayilanProje, projeAdi = varsayilanAd;
    t.slice(bi + 1).forEach((r, n) => {
      const h = k => kol[k] === undefined ? '' : String(r[kol[k]] ?? '').trim();
      if (!r.some(x => String(x).trim())) return;
      if (h('proje') && h('proje') !== proje) { proje = h('proje'); projeAdi = h('projeAdi'); }
      else if (h('projeAdi')) projeAdi = h('projeAdi');
      const asm = h('assembly'), excelSatir = bi + n + 2;
      if (!asm) return uyarilar.push(`${excelSatir}. satırda Assembly No boş, atlandı`);
      if (!proje) return uyarilar.push(`${excelSatir}. satırda Proje No yok, atlandı`);
      if (tarihGibi(proje) || tarihGibi(asm)) uyarilar.push(`${excelSatir}. satır: "${tarihGibi(proje) ? proje : asm}" Excel'de tarihe dönmüş olabilir`);
      const secili = adimKol.filter(([, i]) => isaretli(r[i])).map(([tr]) => tr);
      satirlar.push({ projeNo: proje, projeAdi, assemblyNo: asm, tanim: h('tanim'), adet: h('adet'),
        gerekli: secili.length ? kodlar(secili) : (h('gerekli') ? kodlar(gerekliler(h('gerekli'))) : '') });
    });
    return { sayfa: ad, satirlar, uyarilar, adimSutunu: adimKol.length };
  }
  throw new Error('"Assembly No" başlıklı bir sütun bulunamadı. Şablonu kullanın.');
}

function excelPenceresi(projeNo) {
  const proje = projeNo ? projeListesi().find(p => p.no === projeNo) : null;
  pencere(`<h2>Excel'den imalat listesi</h2>
    <p class="aciklama">Listeyi <a href="${SABLON}" download>şablon Excel dosyasına</a> yapıştırıp kaydedin, sonra buradan seçin.
      Birden çok proje olabilir; sistemde olmayan proje otomatik açılır. Hiçbir şey silinmez.</p>
    <label class="alan">Excel'de Proje No sütunu yoksa kullanılacak proje</label>
    <input class="girdi" id="vp" placeholder="ör. 4590-03" value="${kacis(projeNo)}">
    <input class="girdi" id="va" placeholder="Proje adı (yeni projeyse)" value="${kacis(proje?.ad || '')}">
    <label class="alan">Excel dosyası</label>
    <input class="girdi" id="dosya" type="file" accept=".xlsx,.xlsm,.xls,.csv">
    <div id="onizleme"></div>
    <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">Kapat</button>
      <button class="dugme" type="button" id="yukle" disabled>Yükle</button></div>`,
    (k, kapat) => {
      let sonuc = null;
      const oku_ = async () => {
        const f = k.querySelector('#dosya').files[0]; if (!f) return;
        const on = k.querySelector('#onizleme'); on.innerHTML = '<p class="aciklama">Okunuyor…</p>';
        k.querySelector('#yukle').disabled = true;
        try {
          await xlsxKutuphanesi();
          const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
          sonuc = excelCoz(wb, k.querySelector('#vp').value.trim(), k.querySelector('#va').value.trim());
          const gruplar = {};
          sonuc.satirlar.forEach(s => (gruplar[s.projeNo] ||= []).push(s));
          const mevcutSay = Object.entries(gruplar).reduce((t, [p, l]) => t + l.filter(s => imalatBul(p, s.assemblyNo)).length, 0);
          on.innerHTML = sonuc.satirlar.length ? `
            <div class="onizleme-ozet">${Object.entries(gruplar).map(([p, l]) => {
              const var_ = projeListesi().some(x => x.no === p), mev = l.filter(s => imalatBul(p, s.assemblyNo)).length;
              return `<div><b>${kacis(p)}</b> ${kacis(l[0].projeAdi || projeListesi().find(x => x.no === p)?.ad || '')}
                ${var_ ? '' : '<span class="etiket">yeni proje</span>'} — ${l.length} imalat${mev ? ` (${mev} tanesi zaten var)` : ''}</div>`;
            }).join('')}</div>
            <div class="onizleme-tablo"><table><tr><th>Proje</th><th>Assembly</th><th>Tanım</th><th>Adet</th><th>Adımlar</th></tr>
              ${sonuc.satirlar.slice(0, 8).map(s => `<tr><td>${kacis(s.projeNo)}</td><td>${kacis(s.assemblyNo)}</td><td>${kacis(s.tanim)}</td>
                <td>${kacis(s.adet)}</td><td>${kacis(s.gerekli || 'Tümü')}</td></tr>`).join('')}</table>
              ${sonuc.satirlar.length > 8 ? `<p class="aciklama">… ve ${sonuc.satirlar.length - 8} satır daha</p>` : ''}</div>
            ${mevcutSay ? `<label class="alan">Sistemde zaten olan ${mevcutSay} imalat</label>
              <select class="girdi" id="mevcut"><option value="atla">Atla (dokunma)</option>
              <option value="guncelle">Güncelle (tanım, adet, kontrol adımları Excel'deki gibi olsun)</option></select>` : ''}
            ${sonuc.uyarilar.length ? `<div class="uyari">${sonuc.uyarilar.slice(0, 6).map(kacis).join('<br>')}
              ${sonuc.uyarilar.length > 6 ? `<br>… ${sonuc.uyarilar.length - 6} uyarı daha` : ''}</div>` : ''}`
            : `<div class="uyari">Yüklenecek satır bulunamadı.${sonuc.uyarilar.length ? '<br>' + sonuc.uyarilar.slice(0, 6).map(kacis).join('<br>') : ''}</div>`;
          const d = k.querySelector('#yukle'); d.disabled = !sonuc.satirlar.length; d.textContent = `Yükle (${sonuc.satirlar.length} imalat)`;
        } catch (e) { on.innerHTML = `<div class="uyari">${kacis(e.message)}</div>`; sonuc = null; }
      };
      k.querySelector('#dosya').onchange = oku_;
      k.querySelector('#vp').onchange = k.querySelector('#va').onchange = oku_;
      k.querySelector('#yukle').onclick = async () => {
        if (!sonuc?.satirlar.length) return;
        if (!navigator.onLine) return bildir('Bu işlem için internet gerekli');
        const mevcut = k.querySelector('#mevcut')?.value || 'atla';
        const d = k.querySelector('#yukle'); d.disabled = true;
        const top = { eklenen: 0, guncellenen: 0, atlanan: 0, yeniProje: [], hatalar: [] };
        try {
          for (let i = 0; i < sonuc.satirlar.length; i += 300) {
            d.textContent = `Yükleniyor… ${i}/${sonuc.satirlar.length}`;
            const r = await islem('topluEkle', { satirlar: sonuc.satirlar.slice(i, i + 300), mevcut });
            for (const x of ['eklenen', 'guncellenen', 'atlanan']) top[x] += r[x] || 0;
            top.yeniProje.push(...(r.yeniProje || [])); top.hatalar.push(...(r.hatalar || []));
          }
          kapat();
          bildir(`${top.eklenen} imalat eklendi` + (top.guncellenen ? `, ${top.guncellenen} güncellendi` : '') +
            (top.atlanan ? `, ${top.atlanan} atlandı` : '') + (top.yeniProje.length ? ` • yeni proje: ${top.yeniProje.join(', ')}` : ''), 6000);
          await senkronize(true);
          const tekProje = [...new Set(sonuc.satirlar.map(s => s.projeNo))];
          if (tekProje.length === 1) git('p', tekProje[0]); else ciz();
        } catch (e) {
          d.disabled = false; d.textContent = 'Tekrar dene';
          bildir('Olmadı: ' + e.message + (top.eklenen ? ` (${top.eklenen} imalat eklenmişti; tekrar denerseniz onlar atlanır)` : ''), 7000);
        }
      };
    });
}

// ------------------------------------------------------------------ İmalatlar (proje içi)
let imalatArama = '', imalatFiltre = '';
function projeSayfasi(ic, projeNo) {
  ustBaslik('Proje ' + projeNo, true);
  eylemler([...(ben.yonetici ? [['⇪', 'Excel\'den imalat listesi yükle', () => excelPenceresi(projeNo)]] : []),
    ['↻', 'Eşitle', () => senkronize()]]);
  if (ben.yonetici) fab('+ İmalat', () => imalatPenceresi(projeNo, null));
  const ara = imalatArama.toLocaleLowerCase('tr');
  const filtreler = [['', 'Tümü'], ['yok', 'Başlanmadı'], ['devam', 'Devam eden'], ['tamam', 'Tamamlanan'], ['sorun', 'Uygun Değil var']];
  const acikDavetSay = new Map();
  acikDavetler().filter(d => d['Proje No'] === projeNo).forEach(d => acikDavetSay.set(d['Assembly No'], (acikDavetSay.get(d['Assembly No']) || 0) + 1));
  const liste = imalatlar(projeNo).map(a => ({ a, i: ilerleme(a) })).filter(({ a, i }) =>
    (!ara || (a['Assembly No'] + ' ' + a['Tanım']).toLocaleLowerCase('tr').includes(ara)) &&
    ({ '': true, yok: !i.baslandi, devam: i.baslandi && !i.bitti, tamam: i.bitti, sorun: i.sorunlu })[imalatFiltre]);
  ic.innerHTML = `<input class="ara" id="ara" placeholder="Assembly no veya tanım ara" value="${kacis(imalatArama)}">
    <div class="cipler">${filtreler.map(([d, e]) => `<button class="cip ${d === imalatFiltre ? 'secili' : ''}" data-f="${d}">${e}</button>`).join('')}</div>
    ${liste.length ? `<div class="liste">${liste.map(({ a, i }) => `
      <div class="satir" data-a="${kacis(a['Assembly No'])}"><div class="govde"><div class="ana">${kacis(a['Assembly No'])}</div>
        <div class="alt">${[a['Tanım'], a['Adet'] && a['Adet'] + ' adet'].filter(Boolean).map(kacis).join(' • ') || '&nbsp;'}</div></div>
        ${acikDavetSay.get(a['Assembly No']) ? `<span class="davet-rozet" title="Bekleyen kontrol daveti">🔔 ${acikDavetSay.get(a['Assembly No'])}</span>` : ''}
        <span class="ilerle ${ilerlemeSinif(i)}">${i.tamam}/${i.toplam}</span>
        ${ben.yonetici ? `<button class="menu" data-m="${kacis(a['Assembly No'])}" aria-label="Seçenekler">⋮</button>` : ''}</div>`).join('')}</div>`
      : '<div class="bos">Kayıt yok</div>'}`;
  const a = ic.querySelector('#ara');
  a.oninput = () => { imalatArama = a.value; const pos = a.selectionStart; projeSayfasi(ic, projeNo); const y = ic.querySelector('#ara'); y.focus(); y.setSelectionRange(pos, pos); };
  ic.querySelectorAll('.cip').forEach(c => c.onclick = () => { imalatFiltre = c.dataset.f; projeSayfasi(ic, projeNo); });
  ic.querySelectorAll('.satir').forEach(s => s.onclick = e => {
    const m = e.target.dataset.m;
    if (m) return pencere(`<h2>${kacis(m)}</h2>
      <button class="dugme ikincil tam" type="button" id="duz">Düzenle / gerekli kontrol adımları</button>
      <button class="dugme tehlike tam" type="button" id="sil">Sil</button>
      <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">Kapat</button></div>`, (k, kapat) => {
      k.querySelector('#duz').onclick = () => imalatPenceresi(projeNo, imalatBul(projeNo, m));
      k.querySelector('#sil').onclick = () => { kapat(); onay(m + ' silinsin mi?',
        'İmalat E-Tablo\'dan silinir. Daha önce girilmiş kontrol kayıtları Kontroller sayfasında kalır.', 'Sil',
        () => sunucuIslemi(m + ' silindi', () => islem('imalatSil', { projeNo, assemblyNo: m }))); };
    });
    git('i', projeNo, s.dataset.a);
  });
}
function imalatPenceresi(projeNo, ilk) {
  const secili = new Set(gerekliler(ilk?.['Gerekli Kontroller']).map(t => t.kod));
  pencere(`<h2>${ilk ? kacis(ilk['Assembly No']) : 'Yeni imalat (' + kacis(projeNo) + ')'}</h2>
    <label class="alan">Assembly No</label><input class="girdi" id="no" value="${kacis(ilk?.['Assembly No'] || '')}" ${ilk ? 'disabled' : ''}>
    <label class="alan">Tanım</label><input class="girdi" id="tanim" value="${kacis(ilk?.['Tanım'] || '')}">
    <label class="alan">Adet</label><input class="girdi" id="adet" inputmode="numeric" value="${kacis(ilk?.['Adet'] || '')}">
    <label class="alan">Gerekli kontrol adımları <a href="#" id="hepsi">tümü / hiçbiri</a></label>
    ${TURLER.map(t => `<label class="secim"><input type="checkbox" value="${t.kod}" ${secili.has(t.kod) ? 'checked' : ''}>
      <span>${kacis(t.ad)}<br><span class="soluk">${kacis(t.en)}</span></span></label>`).join('')}
    <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">İptal</button>
      <button class="dugme" type="button" id="kaydet">${ilk ? 'Kaydet' : 'Ekle'}</button></div>`, (k, kapat) => {
    const kutular = [...k.querySelectorAll('input[type=checkbox]')];
    k.querySelector('#hepsi').onclick = e => { e.preventDefault(); const hepsi = kutular.every(x => x.checked); kutular.forEach(x => x.checked = !hepsi); };
    k.querySelector('#kaydet').onclick = () => {
      const no = k.querySelector('#no').value.trim();
      const sec = TURLER.filter(t => kutular.find(x => x.value === t.kod).checked);
      if (!no) return bildir('Assembly No girin');
      if (!sec.length) return bildir('En az bir kontrol adımı seçin');
      const alanlar = { projeNo, assemblyNo: no, tanim: k.querySelector('#tanim').value, adet: k.querySelector('#adet').value, gerekli: kodlar(sec) };
      kapat();
      sunucuIslemi(no + (ilk ? ' güncellendi' : ' eklendi'), () => islem(ilk ? 'imalatGuncelle' : 'imalatEkle', alanlar));
    };
  });
}

// ------------------------------------------------------------------ İmalat detayı
const fotoOnbellek = new Map(); // "proje|assembly" → { fotolar, toplam }
let formTur = '';
function imalatSayfasi(ic, projeNo, asmNo) {
  ustBaslik(asmNo, true);
  eylemler([['↻', 'Eşitle', () => senkronize()]]);
  const a = imalatBul(projeNo, asmNo);
  if (!a) { ic.innerHTML = '<div class="bos">İmalat bulunamadı (silinmiş olabilir).</div>'; return; }
  const adimlar = gerekliler(a['Gerekli Kontroller']);
  const liste = kontrolleri(projeNo, asmNo);
  const son = sonKontroller(liste);
  if (!formTur || !TURLER.some(t => t.ad === formTur))
    formTur = (adimlar.find(t => son[t.ad]?.['Durum'] !== 'Uygun') || adimlar[0]).ad;
  const tamam = adimlar.filter(t => son[t.ad]?.['Durum'] === 'Uygun').length;
  const y = yetki();
  const digerleri = TURLER.filter(t => !adimlar.includes(t));

  ic.innerHTML = `
    <div class="kart imalat-baslik"><div class="soluk">Proje ${kacis(projeNo)}</div><h2>${kacis(asmNo)}</h2>
      ${a['Tanım'] ? `<div>${kacis(a['Tanım'])}</div>` : ''}${a['Adet'] ? `<div class="soluk">Adet: ${kacis(a['Adet'])}</div>` : ''}</div>

    <div class="kart"><h3>Kontrol Adımları • ${tamam} / ${adimlar.length} uygun</h3>
      ${a['Gerekli Kontroller'] ? '' : '<div class="soluk">Gerekli adımlar belirlenmemiş; tümü listeleniyor.</div>'}
      ${adimlar.map((t, i) => { const s = son[t.ad]; return `<div class="adim" data-tur="${kacis(t.ad)}">
        <div class="govde"><div>${i + 1}. ${kacis(t.ad)}</div><div class="soluk">${s ? tarihYaz(s['Kontrol Tarihi']) + ' • ' + kacis(s['Kontrol Eden'] || '-') : kacis(t.en)}</div>
          ${(() => { const d = davetBul(projeNo, asmNo, t.ad); return d ? `<div class="davet-rozet">🔔 Davet: ${kacis(d['Davet Eden'])} • ${kacis(d['Davet Zamanı'])}${d['Not'] ? ' • ' + kacis(d['Not']) : ''}</div>` : ''; })()}</div>
        <span class="sonuc ${durumSinif(s?.['Durum'])}">${kacis(s?.['Durum'] || 'Yapılmadı')}</span></div>`; }).join('')}
      ${y.davet && tamam < adimlar.length ? '<button class="dugme sari tam" id="davetEt" type="button">🔔 Kalite\'yi kontrole davet et</button>' : ''}
    </div>

    <div class="kart"><h3>Fotoğraflar <span class="soluk" id="fotoSayi"></span></h3>
      <label class="dugme ikincil">📷 Fotoğraf çek / seç<input type="file" accept="image/*" capture="environment" multiple hidden id="fotoGirdi"></label>
      <div class="fotolar" id="fotolar"></div></div>

    ${y.kontrol ? '' : `<div class="bilgi-kutu" style="margin-bottom:12px">${y.rolYok ? 'Rolünüz atanmadığı için kontrol giremez ve davet edemezsiniz. Yöneticiden rol isteyin.'
      : 'Kontrol kayıtlarını Kalite girer. İmalat hazırsa yukarıdan Kalite\'yi davet edin; kontrol girilince size bildirim gelir.'}</div>`}
    <div class="kart" id="form" ${y.kontrol ? '' : 'hidden'}><h3>Yeni Kontrol</h3>
      <label class="alan">Kontrol türü</label>
      <select class="girdi" id="tur">${adimlar.map(t => `<option ${t.ad === formTur ? 'selected' : ''}>${kacis(t.ad)}</option>`).join('')}
        ${digerleri.length ? `<optgroup label="Gerekli olmayanlar">${digerleri.map(t => `<option ${t.ad === formTur ? 'selected' : ''}>${kacis(t.ad)}</option>`).join('')}</optgroup>` : ''}</select>
      <label class="alan">Kontrol tarihi</label><input class="girdi" type="date" id="tarih" value="${bugun()}">
      <label class="alan">Kontrol eden</label><input class="girdi" id="eden" value="${kacis(ayar.ad)}">
      <label class="alan">Sonuç</label>
      <div class="durumlar">${DURUMLAR.map((d, i) => `<button type="button" class="cip ${i === 0 ? 'secili' : ''}" data-d="${d}">${d}</button>`).join('')}</div>
      <label class="alan">Notlar</label><textarea class="girdi" id="not"></textarea>
      <button class="dugme tam" id="kaydet" type="button">Kaydet</button></div>

    <div class="kart"><h3>Geçmiş Kontroller</h3>
      ${liste.length ? liste.map(k => `<div class="gecmis">
        ${k['Kontrol Türü'] ? `<div><b>${kacis(k['Kontrol Türü'])}</b></div>` : ''}
        <div class="${durumSinif(k['Durum'])}"><b>${tarihYaz(k['Kontrol Tarihi'])} • ${kacis(k['Durum'])}</b></div>
        ${k['Kontrol Eden'] ? `<div class="soluk">Kontrol eden: ${kacis(k['Kontrol Eden'])}</div>` : ''}
        ${k['Notlar'] ? `<div>${kacis(k['Notlar'])}</div>` : ''}
        ${k._bekliyor ? '<div class="soluk r-uygun-degil">E-Tablo\'ya gönderilmeyi bekliyor</div>' : ''}</div>`).join('')
      : '<div class="soluk">Henüz kontrol yok.</div>'}</div>`;

  // adım seçimi → form
  ic.querySelectorAll('.adim').forEach(x => x.onclick = () => {
    if (!y.kontrol) return;
    formTur = x.dataset.tur; ic.querySelector('#tur').value = formTur;
    ic.querySelector('#form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  ic.querySelector('#tur').onchange = e => formTur = e.target.value;
  ic.querySelector('#davetEt')?.addEventListener('click', () => davetPenceresi(projeNo, asmNo, formTur));
  let durum = DURUMLAR[0];
  ic.querySelectorAll('.durumlar .cip').forEach(c => c.onclick = () => {
    durum = c.dataset.d; ic.querySelectorAll('.durumlar .cip').forEach(x => x.classList.toggle('secili', x === c));
  });
  ic.querySelector('#kaydet').onclick = () => {
    const eden = ic.querySelector('#eden').value.trim();
    if (eden && !ayar.ad) { ayar.ad = eden; sakla('ayar', ayar); }
    bekleyen.push({
      'Kayıt ID': uuid(), 'Proje No': projeNo, 'Assembly No': asmNo, 'Kontrol Türü': ic.querySelector('#tur').value,
      'Kontrol Tarihi': ic.querySelector('#tarih').value || bugun(), 'Kontrol Eden': eden, 'Durum': durum,
      'Notlar': ic.querySelector('#not').value.trim(), 'Kayıt Zamanı': simdi()
    });
    sakla('bekleyen', bekleyen); formTur = '';
    bildir(navigator.onLine ? "Kaydedildi, E-Tablo'ya gönderiliyor" : 'Kaydedildi; internet gelince gönderilecek');
    imalatSayfasi(ic, projeNo, asmNo); senkronize(true);
  };

  // fotoğraflar
  ic.querySelector('#fotoGirdi').onchange = async e => {
    const dosyalar = [...e.target.files]; e.target.value = '';
    for (const d of dosyalar) {
      try {
        const h = await fotoHazirla(d);
        const ad = `${projeNo}_${asmNo}_${simdi().replace(/[-: ]/g, '')}_${Math.random().toString(36).slice(2, 6)}.jpg`.replace(/[\\/:*?"<>|]/g, '_');
        await fotoKuyruk('readwrite', st => st.put({ id: uuid(), projeNo, assemblyNo: asmNo, dosyaAdi: ad, veri: h.veri, kucuk: h.kucuk, zaman: Date.now() }));
      } catch (err) { bildir('Fotoğraf işlenemedi: ' + err.message); }
    }
    bildir(dosyalar.length + ' fotoğraf eklendi' + (navigator.onLine ? ', yükleniyor' : '; internet gelince yüklenecek'));
    fotolariCiz(ic, projeNo, asmNo); senkronize(true);
  };
  fotolariCiz(ic, projeNo, asmNo);
}

async function fotolariCiz(ic, projeNo, asmNo) {
  const kutu = ic.querySelector('#fotolar'); if (!kutu) return;
  const yerel = (await bekleyenFotolar()).filter(f => f.projeNo === projeNo && f.assemblyNo === asmNo);
  const anahtar = projeNo + '|' + asmNo;
  const goster = uzak => {
    if (!ic.querySelector('#fotolar')) return;
    ic.querySelector('#fotoSayi').textContent = `(${(uzak?.toplam || 0) + yerel.length})`;
    kutu.innerHTML = yerel.map(f => `<div class="foto"><img src="data:image/jpeg;base64,${f.kucuk}" alt=""><div class="etiket">yükleniyor…</div></div>`).join('') +
      (uzak?.fotolar || []).map(f => `<div class="foto" data-id="${kacis(f.id)}">${f.kucuk ? `<img src="data:image/jpeg;base64,${f.kucuk}" alt="">` : ''}
        <div class="etiket">${kacis(tarihYaz(f.tarih))}</div></div>`).join('');
    kutu.querySelectorAll('.foto[data-id]').forEach(x => x.onclick = () => fotoGoster(x.dataset.id));
  };
  goster(fotoOnbellek.get(anahtar));
  if (!bagli() || !navigator.onLine || fotoOnbellek.has(anahtar)) return;
  try {
    const j = await islem('fotoListe', { projeNo, assemblyNo: asmNo });
    fotoOnbellek.set(anahtar, j); goster(j);
  } catch (e) { /* fotoğraf listesi alınamadı; sessiz geç */ }
}
async function fotoGoster(id) {
  pencere('<h2>Fotoğraf</h2><p class="soluk">Yükleniyor…</p><div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">Kapat</button></div>');
  try {
    const j = await islem('fotoGetir', { id });
    pencere(`<img class="buyuk-foto" src="data:image/jpeg;base64,${j.veri}" alt="">
      <div class="soluk">${kacis(j.ad)}</div><div class="pencere-dugmeler">
      <a class="dugme ikincil" download="${kacis(j.ad)}" href="data:image/jpeg;base64,${j.veri}">İndir</a>
      <button class="dugme" value="iptal">Kapat</button></div>`);
  } catch (e) { bildir('Fotoğraf açılamadı: ' + e.message); $('#pencere').close(); }
}

// ------------------------------------------------------------------ Ayarlar
function ayarlarSayfasi(ic) {
  ustBaslik('Ayarlar', true); eylemler([]);
  const rol = (ben.rol || 'henüz atanmadı') + (ben.admin ? ' • Admin' : ben.yonetici ? ' • Yönetici' : '');
  ic.innerHTML = `
    <div class="kart"><h3>Kullanıcı</h3>
      <label class="alan">Adınız Soyadınız (Kontrol Eden'e yazılır)</label><input class="girdi" id="ad" value="${kacis(ayar.ad)}">
      <div class="soluk" style="margin-top:8px">Sınıf: ${kacis(rol)}</div>
      ${ben.admin ? '' : `<label class="alan">Admin PIN</label><input class="girdi" id="pin" type="password" inputmode="numeric">
        <button class="dugme ikincil tam" id="admin" type="button">Admin girişi</button>`}
      <button class="dugme tam" id="kaydet" type="button">Kaydet</button></div>
    <div class="kart"><h3>Bildirimler</h3>
      <div class="soluk">${ben.rol === 'Kalite' || ben.admin ? 'İmalatçı bir kontrol için davet edince telefonunuza anında bildirim gelir.'
        : ben.rol === 'İmalatçı' ? 'Davet ettiğiniz kontrol Kalite tarafından girilince bildirim gelir.' : 'Rolünüz atanınca bildirimler başlar.'}
        ${!pushDestek() ? '<br><b>Bu tarayıcı bildirim desteklemiyor.</b>' + (iPhone() ? ' iPhone\'da uygulamayı ana ekrana ekleyip oradan açın.' : '')
          : Notification.permission === 'granted' ? (ayar.pushImza ? '<br>✔ Bu cihaz kayıtlı.' : '<br>Kaydediliyor…') : Notification.permission === 'denied' ? '<br><b>Bildirim izni kapalı</b> (telefon ayarlarından açın).' : ''}</div>
      ${pushDestek() && Notification.permission !== 'granted' ? '<button class="dugme sari tam" id="pushAc" type="button">🔔 Bildirimleri aç</button>' : ''}
      <button class="dugme ikincil tam" id="pushTest" type="button">Test bildirimi gönder</button></div>
    <div class="kart"><h3>Bağlantı</h3>
      <div class="soluk">${bagli() ? 'Bağlı ✓' : 'Bağlı değil'}${veri.zaman ? ' • son eşitleme: ' + kacis(veri.zaman) : ''}</div>
      <label class="alan">Bağlantı linkini yapıştırın</label>
      <textarea class="girdi" id="link" placeholder="WhatsApp'tan gelen linki buraya yapıştırın"></textarea>
      <button class="dugme ikincil tam" id="baglan" type="button">Bağlan</button>
      ${bagli() ? '<button class="dugme ikincil tam" id="paylas" type="button">Bağlantıyı paylaş (WhatsApp vb.)</button>' : ''}</div>
    <div class="kart"><h3>Telefona kurulum</h3>
      <div class="soluk">iPhone: Safari'de <b>Paylaş ⎋ › Ana Ekrana Ekle</b>. Android: Chrome menüsü <b>⋮ › Ana ekrana ekle / Uygulamayı yükle</b>.<br>
      Ana ekrana ekledikten sonra uygulamayı oradan açın.</div>
      <div class="soluk" style="margin-top:8px">Sürüm ${SURUM} • Cihaz ${kacis(ayar.cihaz.slice(0, 8))}</div></div>`;
  ic.querySelector('#kaydet').onclick = () => { ayar.ad = ic.querySelector('#ad').value.trim(); sakla('ayar', ayar); bildir('Kaydedildi'); senkronize(true); };
  ic.querySelector('#pushAc')?.addEventListener('click', () => bildirimleriAc().then(() => { bildir('Bildirimler açıldı ✔'); ayarlarSayfasi(ic); }).catch(e => bildir(e.message, 6000)));
  ic.querySelector('#pushTest').onclick = () => sunucuIslemi('Test bildirimi gönderildi; birkaç saniye içinde gelmeli', async () => {
    if (pushDestek() && Notification.permission === 'granted') await tokenKaydet(true);
    await islem('bildirimTest', {});
  });
  const adm = ic.querySelector('#admin');
  if (adm) adm.onclick = () => {
    const pin = ic.querySelector('#pin').value.trim(); if (!pin) return;
    ayar.ad = ic.querySelector('#ad').value.trim() || ayar.ad; sakla('ayar', ayar);
    sunucuIslemi('Admin yetkisi verildi', async () => { const j = await islem('adminOl', { pin, ad: ayar.ad }); ben = j.ben; sakla('ben', ben); });
  };
  ic.querySelector('#baglan').onclick = () => {
    const b = baglantiCoz(ic.querySelector('#link').value);
    if (!b) return bildir('Bu bir İmalat Kontrol bağlantı linki değil');
    baglantiUygula(b); bildir('Bağlantı kuruldu'); senkronize(); git();
  };
  const p = ic.querySelector('#paylas');
  if (p) p.onclick = async () => {
    const link = paylasimLinki();
    const metin = 'İmalat Kontrol uygulaması. Bu linki açıp telefonun ana ekranına ekleyin:\n' + link;
    try { if (navigator.share) await navigator.share({ title: 'İmalat Kontrol', text: metin }); else { await navigator.clipboard.writeText(metin); bildir('Link kopyalandı'); } }
    catch (e) { /* paylaşım iptal */ }
  };
}

// ------------------------------------------------------------------ Admin paneli
function adminSayfasi(ic) {
  ustBaslik('Admin Paneli', true); eylemler([['↻', 'Yenile', () => senkronize()]]);
  if (!ben.admin) { ic.innerHTML = '<div class="bos">Bu ekran için Admin yetkisi gerekli.</div>'; return; }
  const liste = (veri.kullanicilar || []).filter(k => k['Cihaz ID'])
    .sort((a, b) => (b['Admin'] === 'Evet') - (a['Admin'] === 'Evet') || (a['Ad'] || '').localeCompare(b['Ad'] || '', 'tr'));
  const say = r => liste.filter(k => (k['Rol'] || '') === r).length;
  ic.innerHTML = `<div class="soluk" style="margin:4px 2px 10px">${liste.length} kullanıcı • İmalatçı: ${say('İmalatçı')} • Kalite: ${say('Kalite')} • Sınıflandırılmamış: ${say('')}<br>
    Kişiye dokunarak sınıfını ve yönetici yetkisini değiştirin.</div>
    <div class="liste">${liste.map(k => {
      const admin = k['Admin'] === 'Evet', yon = admin || k['Yönetici'] === 'Evet';
      return `<div class="satir" data-c="${kacis(k['Cihaz ID'])}"><div class="govde">
        <div class="ana">${kacis(k['Ad'] || '(adsız)')}${k['Cihaz ID'] === ayar.cihaz ? ' (siz)' : ''}</div>
        <div class="alt">${[admin ? 'Admin' : yon ? 'Yönetici' : '', k['Son Görülme'] && 'Son görülme: ' + k['Son Görülme']].filter(Boolean).map(kacis).join(' • ')}</div></div>
        <span class="cip">${kacis(k['Rol'] || 'Rol yok')}</span></div>`;
    }).join('')}</div>`;
  ic.querySelectorAll('.satir').forEach(s => s.onclick = () => {
    const k = liste.find(x => x['Cihaz ID'] === s.dataset.c);
    const admin = k['Admin'] === 'Evet', yon = admin || k['Yönetici'] === 'Evet', kendisi = k['Cihaz ID'] === ayar.cihaz;
    pencere(`<h2>${kacis(k['Ad'] || '(adsız)')}</h2><label class="alan">Sınıf</label>
      ${ROLLER.map(([d, e]) => `<label class="secim"><input type="radio" name="rol" value="${d}" ${(k['Rol'] || '') === d ? 'checked' : ''}><span>${e}</span></label>`).join('')}
      <label class="secim"><input type="checkbox" id="yon" ${yon ? 'checked' : ''} ${admin ? 'disabled' : ''}>
        <span>Yönetici<br><span class="soluk">${admin ? 'Admin her zaman yöneticidir' : 'Proje ve imalat ekleyip silebilir'}</span></span></label>
      ${kendisi ? '' : '<button class="dugme tehlike tam" type="button" id="sil">Kullanıcıyı listeden sil</button>'}
      <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">İptal</button><button class="dugme" type="button" id="kaydet">Kaydet</button></div>`,
      (p, kapat) => {
        p.querySelector('#kaydet').onclick = () => {
          const rol = p.querySelector('input[name=rol]:checked')?.value ?? '';
          kapat(); sunucuIslemi((k['Ad'] || 'Kullanıcı') + ' güncellendi',
            () => islem('kullaniciGuncelle', { hedef: k['Cihaz ID'], rol, yonetici: p.querySelector('#yon').checked }));
        };
        const sil = p.querySelector('#sil');
        if (sil) sil.onclick = () => { kapat(); onay((k['Ad'] || 'Kullanıcı') + ' silinsin mi?', 'Kullanıcı listeden kaldırılır. Uygulamayı tekrar açarsa yetkisiz olarak yeniden görünür.', 'Sil',
          () => sunucuIslemi('Kullanıcı silindi', () => islem('kullaniciSil', { hedef: k['Cihaz ID'] }))); };
      });
  });
}

// ------------------------------------------------------------------ başlangıç
function adSor() {
  if (ayar.ad || !bagli()) return;
  pencere(`<h2>Hoş geldiniz</h2><label class="alan">Adınız Soyadınız</label><input class="girdi" id="ad" autocomplete="name">
    <div class="soluk">Kontrol kayıtlarına "Kontrol Eden" olarak yazılır.</div>
    <div class="pencere-dugmeler"><button class="dugme ikincil" value="iptal">Sonra</button><button class="dugme" type="button" id="tamam">Kaydet</button></div>`,
    (k, kapat) => k.querySelector('#tamam').onclick = () => {
      const ad = k.querySelector('#ad').value.trim(); if (!ad) return;
      ayar.ad = ad; sakla('ayar', ayar); kapat(); senkronize(true);
    });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
ciz();
adSor();
senkronize(true);
