const API_URL = 'https://script.google.com/macros/s/AKfycbwiuh0wVAjd9wv8zuTPx4t4NHFqaOBpV_fPBhP25-UnGd_G7Goh9HjjvYp4JxMut-c/exec';

const state = {
  role: sessionStorage.getItem('bp_role') || 'guest', // guest | kasir | admin
  produk: [],
  pengaturan: {},
  orders: [],
  customers: [],
  cart: {}, // { ID_Produk: qty }
  selectedCat: 'Semua',
  kasirFilter: 'Menunggu',
  lastOrderId: localStorage.getItem('bp_last_order') || '',
  charts: { menu: null, metode: null },
  kasirTimer: null
};

const rp = (n) => 'Rp ' + (Number(n) || 0).toLocaleString('id-ID');
const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 2600);
}

async function apiGet(params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${API_URL}?${qs}`);
  return res.json();
}

async function apiPost(payload) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

/** ============================================================
 * INISIALISASI & NAVIGASI
 * ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  bindEvents();
  applyRoleUI();
  await loadInit();

  const urlParams = new URLSearchParams(window.location.search);
  const notaParam = urlParams.get('nota');
  if (notaParam) {
    state.lastOrderId = notaParam;
    $('inputCariNota').value = notaParam;
    switchView('nota');
    loadNota(notaParam);
  }
});

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => $(btn.dataset.close).classList.add('hidden'));
  });

  $('searchMenu').addEventListener('input', renderMenu);
  $('btnOpenCheckout').addEventListener('click', openCheckoutModal);
  $('formCheckout').addEventListener('submit', submitOrder);

  $('btnRoleToggle').addEventListener('click', () => {
    if (state.role === 'guest') {
      $('inputPin').value = '';
      $('modalLogin').classList.remove('hidden');
    } else {
      switchView(state.role === 'admin' ? 'laporan' : 'kasir');
    }
  });

  $('formLogin').addEventListener('submit', handleLogin);
  $('btnLogout').addEventListener('click', () => {
    state.role = 'guest';
    sessionStorage.removeItem('bp_role');
    applyRoleUI();
    switchView('order');
    showToast('Berhasil keluar');
  });

  $('btnCariNota').addEventListener('click', () => {
    const id = $('inputCariNota').value.trim();
    if (id) loadNota(id);
  });
  $('btnRefreshNota').addEventListener('click', () => {
    const id = $('inputCariNota').value.trim() || state.lastOrderId;
    if (id) loadNota(id);
  });
  $('btnLihatNotaSetelahOrder').addEventListener('click', () => {
    $('modalPayment').classList.add('hidden');
    $('inputCariNota').value = state.lastOrderId;
    switchView('nota');
    loadNota(state.lastOrderId);
  });

  $('btnRefreshKasir').addEventListener('click', loadKasirOrders);
  document.querySelectorAll('#kasirFilter .chip').forEach((c) => {
    c.addEventListener('click', () => {
      document.querySelectorAll('#kasirFilter .chip').forEach((x) => x.classList.remove('active'));
      c.classList.add('active');
      state.kasirFilter = c.dataset.filter;
      renderKasirOrders();
    });
  });

  $('btnTambahProduk').addEventListener('click', () => openProdukModal(null));
  $('formProduk').addEventListener('submit', submitProduk);
  $('searchPelanggan').addEventListener('input', renderCustomers);
  $('btnExportPelanggan').addEventListener('click', exportCustomersCSV);
  $('btnRefreshLaporan').addEventListener('click', loadAnalytics);
  $('btnExportLaporan').addEventListener('click', exportOrdersCSV);

  document.querySelectorAll('.ai-quick').forEach((b) => {
    b.addEventListener('click', () => {
      $('aiQuestionInput').value = b.dataset.q;
      askAI();
    });
  });
  $('btnAskAI').addEventListener('click', askAI);
  $('formPengaturan').addEventListener('submit', submitPengaturan);
}

function applyRoleUI() {
  document.querySelectorAll('.role-kasir').forEach((el) => {
    el.classList.toggle('hidden', state.role === 'guest');
  });
  document.querySelectorAll('.role-admin').forEach((el) => {
    el.classList.toggle('hidden', state.role !== 'admin');
  });
}

function switchView(name) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));

  const target = $('view-' + name);
  if (target) target.classList.add('active');
  const tab = document.querySelector(`.tab-btn[data-view="${name}"]`);
  if (tab) tab.classList.add('active');

  clearInterval(state.kasirTimer);
  if (name === 'kasir') {
    loadKasirOrders();
    state.kasirTimer = setInterval(loadKasirOrders, 15000);
  } else if (name === 'produk') {
    renderAdminProduk();
  } else if (name === 'pelanggan') {
    loadCustomers();
  } else if (name === 'laporan') {
    loadAnalytics();
  } else if (name === 'pengaturan') {
    fillPengaturanForm();
  }
}

async function loadInit() {
  try {
    const cached = localStorage.getItem('bp_menu_cache');
    if (cached) {
      state.produk = JSON.parse(cached);
      renderCategories();
      renderMenu();
    }
    const res = await apiGet({ action: 'getInit' });
    if (res.ok) {
      state.produk = res.produk || [];
      state.pengaturan = res.pengaturan || {};
      localStorage.setItem('bp_menu_cache', JSON.stringify(state.produk));
      applySettingsHeader();
      renderCategories();
      renderMenu();
    }
  } catch (e) {
    showToast('Mode offline: menampilkan menu tersimpan');
  }
}

function applySettingsHeader() {
  const s = state.pengaturan;
  if (s.Nama_Toko) {
    $('hdrNamaToko').textContent = s.Nama_Toko;
    $('heroTitle').textContent = s.Nama_Toko;
  }
  if (s.Tagline) $('hdrTagline').textContent = s.Tagline;
  if (s.Hero_Badge && $('heroBadge')) $('heroBadge').textContent = s.Hero_Badge;
  if (s.Hero_Subtitle && $('heroSubtitle')) $('heroSubtitle').textContent = s.Hero_Subtitle;
}

/** ============================================================
 * HALAMAN ORDER & KERANJANG
 * ============================================================ */
function renderCategories() {
  const cats = ['Semua', ...new Set(state.produk.map((p) => p.Kategori).filter(Boolean))];
  $('categoryChips').innerHTML = cats.map((cat) =>
    `<button class="chip ${cat === state.selectedCat ? 'active' : ''}" data-cat="${cat}">${cat}</button>`
  ).join('');
  document.querySelectorAll('#categoryChips .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCat = btn.dataset.cat;
      renderCategories();
      renderMenu();
    });
  });
}

function renderMenu() {
  const q = $('searchMenu').value.toLowerCase().trim();
  const list = state.produk.filter((p) => {
    const matchCat = state.selectedCat === 'Semua' || p.Kategori === state.selectedCat;
    const matchQ = !q || p.Nama_Menu.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  $('menuGrid').innerHTML = list.map((p) => {
    const qty = state.cart[p.ID_Produk] || 0;
    const soldOut = p.Status_Stok === 'Habis';
    const img = p.Foto_URL || 'https://placehold.co/400x400/FEE2E2/D92632?text=Menu';
    return `
      <div class="menu-card ${soldOut ? 'soldout' : ''}">
        <img class="menu-img" src="${img}" alt="${p.Nama_Menu}" loading="lazy" />
        <div class="menu-body">
          <div>
            <div class="menu-cat">${p.Kategori}</div>
            <div class="menu-name">${p.Nama_Menu}</div>
          </div>
          <div class="row-between">
            <span class="menu-price">${rp(p.Harga)}</span>
            ${soldOut ? '<span class="badge badge-red">Habis</span>' : (
              qty > 0
                ? `<div class="stepper"><button onclick="updateCart('${p.ID_Produk}', -1)">-</button><span>${qty}</span><button onclick="updateCart('${p.ID_Produk}', 1)">+</button></div>`
                : `<button class="qty-btn" onclick="updateCart('${p.ID_Produk}', 1)">+</button>`
            )}
          </div>
        </div>
      </div>`;
  }).join('') || '<p class="muted">Menu tidak ditemukan.</p>';
}

window.updateCart = function (id, delta) {
  const next = (state.cart[id] || 0) + delta;
  if (next <= 0) delete state.cart[id];
  else state.cart[id] = next;
  renderMenu();
  renderCartBar();
};

function getCartDetails() {
  const items = [];
  let total = 0;
  let qtyTotal = 0;
  Object.entries(state.cart).forEach(([id, qty]) => {
    const p = state.produk.find((x) => x.ID_Produk === id);
    if (!p) return;
    items.push({ id: p.ID_Produk, nama: p.Nama_Menu, harga: p.Harga, qty });
    total += p.Harga * qty;
    qtyTotal += qty;
  });
  return { items, total, qtyTotal };
}

function renderCartBar() {
  const { total, qtyTotal } = getCartDetails();
  $('cartBar').classList.toggle('hidden', qtyTotal === 0);
  $('cartBarCount').textContent = `${qtyTotal} item dipilih`;
  $('cartBarTotal').textContent = rp(total);
}

function openCheckoutModal() {
  const { items, total } = getCartDetails();
  if (!items.length) return;
  $('checkoutItems').innerHTML = items.map((it) =>
    `<div class="row-between"><span>${it.nama} x${it.qty}</span><strong>${rp(it.harga * it.qty)}</strong></div>`
  ).join('');
  $('checkoutTotal').textContent = rp(total);
  $('modalCheckout').classList.remove('hidden');
}

async function submitOrder(e) {
  e.preventDefault();
  const { items, total } = getCartDetails();
  if (!items.length) return;

  const fd = new FormData(e.target);
  const payload = {
    action: 'createOrder',
    nama: fd.get('nama'),
    wa: fd.get('wa'),
    catatan: fd.get('catatan'),
    tipeOrder: fd.get('tipeOrder'),
    metodeBayar: fd.get('metodeBayar'),
    items,
    totalBayar: total
  };

  showToast('Mengirim pesanan...');
  const res = await apiPost(payload);
  if (!res.ok) return showToast('Gagal: ' + (res.error || 'Error'));

  state.cart = {};
  renderMenu();
  renderCartBar();
  $('modalCheckout').classList.add('hidden');
  state.lastOrderId = res.order.ID_Order;
  localStorage.setItem('bp_last_order', state.lastOrderId);

  showPaymentModal(res.order);
}

/** ============================================================
 * QRIS DINAMIS (EMVCo CRC16) & MODAL BAYAR
 * ============================================================ */
function crc16(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
    }
  }
  return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
}

function makeDynamicQRIS(staticQris, amount) {
  if (!staticQris || staticQris.length < 20) return '';
  let qris = staticQris.slice(0, -4).replace('010211', '010212');
  const amtStr = String(Math.round(amount));
  const tag54 = '54' + String(amtStr.length).padStart(2, '0') + amtStr;
  const idx58 = qris.indexOf('5802ID');
  if (idx58 === -1) return staticQris;
  qris = qris.slice(0, idx58) + tag54 + qris.slice(idx58);
  return qris + crc16(qris);
}

function downloadQrisImage(filename) {
  const box = $('qrisBox');
  const canvas = box.querySelector('canvas');
  const img = box.querySelector('img');

  const saveDataUrl = (url) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (canvas) {
    // Tambah latar putih & margin agar mudah di-scan dari galeri
    const pad = 20;
    const out = document.createElement('canvas');
    out.width = canvas.width + pad * 2;
    out.height = canvas.height + pad * 2;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, pad, pad);
    saveDataUrl(out.toDataURL('image/png'));
  } else if (img && img.src) {
    if (img.src.startsWith('data:')) {
      saveDataUrl(img.src);
    } else {
      // Fallback jika QR berasal dari api.qrserver.com
      window.open(img.src, '_blank');
    }
  }
}

function showPaymentModal(order) {
  $('payQueueNo').textContent = order.Nomor_Antrian;
  $('payInfoText').textContent = `Total: ${rp(order.Total_Bayar)} (${order.Metode_Bayar}) • ${order.Tipe_Order}`;
  $('qrisBox').classList.add('hidden');
  $('transferBox').classList.add('hidden');

  if (order.Metode_Bayar === 'QRIS') {
    const dyn = makeDynamicQRIS(state.pengaturan.String_QRIS_Statis, order.Total_Bayar);
    $('qrisBox').innerHTML = '';
    $('qrisBox').style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;';
    $('qrisBox').classList.remove('hidden');

    if (dyn) {
      const qrWrap = document.createElement('div');
      qrWrap.style.cssText = 'display:inline-block;background:#fff;padding:12px;border-radius:12px;';
      $('qrisBox').appendChild(qrWrap);

      try {
        new QRCode(qrWrap, {
          text: dyn,
          width: 220,
          height: 220,
          correctLevel: QRCode.CorrectLevel.M
        });
      } catch (err) {
        qrWrap.innerHTML = `<img src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(dyn)}" alt="QRIS Dinamis" style="width:220px;height:220px;" />`;
      }

      const btnDl = document.createElement('button');
      btnDl.type = 'button';
      btnDl.textContent = 'Download QRIS';
      btnDl.style.cssText = 'display:block;width:100%;max-width:244px;margin-top:4px;padding:12px 16px;border:none;border-radius:10px;background:#16a34a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;';
      btnDl.onclick = () => downloadQrisImage(`QRIS-${order.Nomor_Antrian}.png`);
      $('qrisBox').appendChild(btnDl);

      const note = document.createElement('p');
      note.className = 'muted';
      note.style.cssText = 'font-size:12px;margin:0;max-width:244px;line-height:1.4;';
      note.textContent = 'Simpan gambar QRIS lalu upload dari galeri di aplikasi m-banking / e-wallet.';
      $('qrisBox').appendChild(note);
    } else {
      $('qrisBox').innerHTML = `<p class="muted">Scan QRIS di meja kasir sejumlah <strong>${rp(order.Total_Bayar)}</strong>.<br>(Admin belum mengisi String QRIS Statis di Pengaturan.)</p>`;
    }
  } else if (order.Metode_Bayar === 'Transfer') {
    $('transferBox').classList.remove('hidden');
    $('transferBox').innerHTML = `<strong>Transfer ke Rekening:</strong><p class="mt-2">${state.pengaturan.Info_Rekening || '-'}</p><p class="mt-2">Nominal: <strong>${rp(order.Total_Bayar)}</strong></p>`;
  }

  $('modalPayment').classList.remove('hidden');
}

/** ============================================================
 * NOTA DIGITAL
 * ============================================================ */
async function loadNota(idOrder) {
  $('notaContainer').innerHTML = '<p class="muted">Memuat nota...</p>';
  const res = await apiGet({ action: 'getOrderById', id: idOrder });
  if (!res.ok) {
    $('notaContainer').innerHTML = `<div class="card"><p>${res.error}</p></div>`;
    return;
  }
  const o = res.order;
  const paid = o.Status_Bayar === 'Lunas';
  const itemsHtml = (o.Detail_Item || []).map((it) =>
    `<div class="row-between"><span>${it.nama} x${it.qty}</span><span>${rp(it.harga * it.qty)}</span></div>`
  ).join('');

  $('notaContainer').innerHTML = `
    <div class="card">
      <div class="row-between mb-2">
        <div>
          <strong>${state.pengaturan.Nama_Toko || 'Bazaar Pro'}</strong>
          <div class="muted">${o.ID_Order}</div>
        </div>
        <span class="badge ${paid ? 'badge-green' : 'badge-amber'}">${paid ? 'LUNAS' : 'MENUNGGU BAYAR'}</span>
      </div>
      <div class="center-text mb-2">
        <div class="queue-badge">${o.Nomor_Antrian}</div>
        <div class="muted">Status Pesanan: <strong>${o.Status_Pesanan}</strong> • ${o.Tipe_Order}</div>
      </div>
      <div class="stack mb-2">
        <div><strong>Pemesan:</strong> ${o.Nama_Pemesan} (${o.No_WA})</div>
        <div><strong>Waktu:</strong> ${o.Waktu}</div>
        ${o.Catatan ? `<div><strong>Catatan:</strong> ${o.Catatan}</div>` : ''}
      </div>
      <div class="stack mb-2" style="border-top:1px dashed #E2E8F0;padding-top:8px;">${itemsHtml}</div>
      <div class="total-row"><strong>Total (${o.Metode_Bayar})</strong><strong>${rp(o.Total_Bayar)}</strong></div>
      <div class="row-gap mt-2 no-print">
        <button class="btn btn-outline" onclick="window.print()">Cetak / PDF</button>
        <button class="btn btn-green" onclick="shareNotaWA('${o.ID_Order}','${o.Nomor_Antrian}','${o.No_WA}',${o.Total_Bayar})">Kirim WA</button>
      </div>
    </div>`;
}

window.shareNotaWA = function (id, qNo, wa, total) {
  const link = `${location.origin}${location.pathname}?nota=${encodeURIComponent(id)}`;
  const msg = `Halo! Ini Nota Digital pesanan Anda di ${state.pengaturan.Nama_Toko || 'Bazaar Pro'}.\nNo. Antrian: *${qNo}*\nTotal: *${rp(total)}*\nLihat Nota: ${link}`;
  window.open(`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`, '_blank');
};

/** ============================================================
 * LOGIN & KASIR
 * ============================================================ */
async function handleLogin(e) {
  e.preventDefault();
  const pin = $('inputPin').value.trim();
  const res = await apiPost({ action: 'loginPin', pin });
  if (!res.ok) return showToast('PIN salah!');
  state.role = res.role;
  sessionStorage.setItem('bp_role', res.role);
  $('modalLogin').classList.add('hidden');
  applyRoleUI();
  switchView('kasir');
  showToast(`Login sebagai ${res.role.toUpperCase()}`);
}

async function loadKasirOrders() {
  const res = await apiGet({ action: 'getOrders' });
  if (res.ok) {
    state.orders = res.orders || [];
    renderKasirOrders();
  }
}

function renderKasirOrders() {
  const f = state.kasirFilter;
  const list = state.orders.filter((o) => {
    if (f === 'Menunggu') return o.Status_Bayar === 'Menunggu';
    if (f === 'Diproses') return o.Status_Bayar === 'Lunas' && o.Status_Pesanan === 'Diproses';
    if (f === 'Siap') return o.Status_Pesanan === 'Siap';
    return o.Status_Pesanan === 'Selesai';
  });

  $('kasirOrdersList').innerHTML = list.map((o) => {
    const cls = o.Tipe_Order === 'Makan di Tempat' ? 'dine-in' : 'take-away';
    const itemsTxt = (o.Detail_Item || []).map((i) => `${i.nama} x${i.qty}`).join(', ');
    return `
      <div class="card order-card ${cls}">
        <div class="row-between">
          <strong>${o.Nomor_Antrian} • ${o.Nama_Pemesan}</strong>
          <span class="badge ${o.Tipe_Order === 'Makan di Tempat' ? 'badge-blue' : 'badge-amber'}">${o.Tipe_Order}</span>
        </div>
        <p class="muted mt-2">${itemsTxt}</p>
        <div class="row-between mt-2">
          <strong>${rp(o.Total_Bayar)} (${o.Metode_Bayar})</strong>
          <span class="muted">${o.Waktu.slice(11, 16)}</span>
        </div>
        <div class="row-gap mt-2" style="flex-wrap:wrap;">
          ${o.Status_Bayar === 'Menunggu' ? `<button class="btn btn-green btn-sm" onclick="updateStatus('${o.ID_Order}', {Status_Bayar:'Lunas', Status_Pesanan:'Diproses'})">✓ Lunas</button>` : ''}
          ${o.Status_Bayar === 'Lunas' && o.Status_Pesanan === 'Diproses' ? `<button class="btn btn-amber btn-sm" onclick="updateStatus('${o.ID_Order}', {Status_Pesanan:'Siap'}); callQueue('${o.Nomor_Antrian}','${o.Nama_Pemesan}')">Siap & Panggil</button>` : ''}
          <button class="btn btn-primary btn-sm" onclick="callQueue('${o.Nomor_Antrian}','${o.Nama_Pemesan}')">🔊 Panggil</button>
          <button class="btn btn-outline btn-sm" onclick="shareNotaWA('${o.ID_Order}','${o.Nomor_Antrian}','${o.No_WA}',${o.Total_Bayar})">WA Nota</button>
          ${o.Status_Pesanan === 'Siap' ? `<button class="btn btn-outline btn-sm" onclick="updateStatus('${o.ID_Order}', {Status_Pesanan:'Selesai'})">Selesai</button>` : ''}
        </div>
      </div>`;
  }).join('') || '<p class="muted">Tidak ada pesanan di tab ini.</p>';
}

window.updateStatus = async function (idOrder, patch) {
  const res = await apiPost({
    action: 'updateOrderStatus',
    idOrder,
    baseUrl: `${location.origin}${location.pathname}`,
    ...patch
  });
  if (res.ok) {
    showToast('Status diperbarui');
    loadKasirOrders();
  } else {
    showToast('Gagal: ' + res.error);
  }
};

window.callQueue = function (no, nama) {
  $('kasirActiveCall').classList.remove('hidden');
  $('kasirActiveCall').innerHTML = `<strong>MEMANGGIL ANTRIAN</strong><div style="font-size:1.8rem;font-weight:800;">${no}</div><div>Atas nama ${nama}</div>`;
  if ('speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(`Nomor antrian ${no.replace('-', ' ')}, atas nama ${nama}, silakan menuju kasir.`);
    utter.lang = 'id-ID';
    utter.rate = 0.95;
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  }
};

/** ============================================================
 * ADMIN: PRODUK, PELANGGAN, LAPORAN, AI, PENGATURAN
 * ============================================================ */
function renderAdminProduk() {
  $('adminProdukList').innerHTML = state.produk.map((p) => `
    <div class="card row-between">
      <div>
        <strong>${p.Nama_Menu}</strong>
        <div class="muted">${p.Kategori} • ${rp(p.Harga)}</div>
      </div>
      <div class="row-gap">
        <button class="btn btn-sm ${p.Status_Stok === 'Tersedia' ? 'btn-green' : 'btn-outline'}" onclick="toggleStok('${p.ID_Produk}')">${p.Status_Stok}</button>
        <button class="btn btn-sm btn-outline" onclick='openProdukModal(${JSON.stringify(p)})'>Edit</button>
        <button class="btn btn-sm btn-ghost" onclick="hapusProduk('${p.ID_Produk}')">🗑</button>
      </div>
    </div>`).join('');
}

window.openProdukModal = function (p) {
  const f = $('formProduk');
  f.reset();
  $('modalProdukTitle').textContent = p ? 'Edit Menu' : 'Tambah Menu';
  if (p) {
    Object.keys(p).forEach((k) => { if (f.elements[k]) f.elements[k].value = p[k]; });
  }
  $('modalProduk').classList.remove('hidden');
};

async function submitProduk(e) {
  e.preventDefault();
  const product = Object.fromEntries(new FormData(e.target).entries());
  const res = await apiPost({ action: 'saveProduct', product });
  if (res.ok) {
    state.produk = res.produk;
    localStorage.setItem('bp_menu_cache', JSON.stringify(state.produk));
    $('modalProduk').classList.add('hidden');
    renderAdminProduk();
    renderCategories();
    renderMenu();
    showToast('Menu tersimpan');
  }
}

window.toggleStok = async function (id) {
  const res = await apiPost({ action: 'toggleStock', id });
  if (res.ok) {
    const p = state.produk.find((x) => x.ID_Produk === id);
    if (p) p.Status_Stok = res.status;
    renderAdminProduk();
    renderMenu();
  }
};

window.hapusProduk = async function (id) {
  if (!confirm('Hapus menu ini?')) return;
  const res = await apiPost({ action: 'deleteProduct', id });
  if (res.ok) {
    state.produk = state.produk.filter((x) => x.ID_Produk !== id);
    renderAdminProduk();
    renderMenu();
    showToast('Menu dihapus');
  }
};

async function loadCustomers() {
  const res = await apiGet({ action: 'getCustomers' });
  if (res.ok) {
    state.customers = res.customers || [];
    renderCustomers();
  }
}

function renderCustomers() {
  const q = $('searchPelanggan').value.toLowerCase().trim();
  const list = state.customers.filter((c) =>
    !q || c.Nama_Terakhir.toLowerCase().includes(q) || c.No_WA.includes(q)
  );
  $('pelangganTbody').innerHTML = list.map((c) =>
    `<tr><td>${c.Nama_Terakhir}</td><td>${c.No_WA}</td><td>${c.Jumlah_Kunjungan}x</td><td>${rp(c.Total_Belanja)}</td></tr>`
  ).join('') || '<tr><td colspan="4" class="muted">Belum ada data.</td></tr>';
}

async function loadAnalytics() {
  const res = await apiGet({ action: 'getAnalytics' });
  if (!res.ok) return;
  const a = res.analytics;
  $('kpiHariIni').textContent = rp(a.omzetHariIni);
  $('kpiTotal').textContent = rp(a.omzetTotal);
  $('kpiTrx').textContent = a.totalTransaksiLunas;

  if (state.charts.menu) state.charts.menu.destroy();
  state.charts.menu = new Chart($('chartMenu'), {
    type: 'bar',
    data: {
      labels: a.topMenus.map((m) => m.nama),
      datasets: [{ label: 'Terjual', data: a.topMenus.map((m) => m.qty), backgroundColor: '#D92632' }]
    },
    options: { responsive: true, plugins: { legend: { display: false } } }
  });

  if (state.charts.metode) state.charts.metode.destroy();
  state.charts.metode = new Chart($('chartMetode'), {
    type: 'doughnut',
    data: {
      labels: Object.keys(a.perMetode),
      datasets: [{ data: Object.values(a.perMetode), backgroundColor: ['#D92632', '#2563EB', '#16A34A'] }]
    },
    options: { responsive: true }
  });
}

async function askAI() {
  const q = $('aiQuestionInput').value.trim();
  if (!q) return;
  $('aiAnswerBox').textContent = 'Menganalisa data penjualan...';
  const res = await apiPost({ action: 'askAI', question: q });
  $('aiAnswerBox').textContent = res.ok ? res.answer : ('Gagal: ' + res.error);
}

function fillPengaturanForm() {
  const f = $('formPengaturan');
  ['Nama_Toko', 'Alamat_Singkat', 'Tagline', 'Hero_Badge', 'Hero_Subtitle', 'String_QRIS_Statis', 'Info_Rekening', 'Mode_WA'].forEach((k) => {
    if (f.elements[k]) f.elements[k].value = state.pengaturan[k] || '';
  });
}

async function submitPengaturan(e) {
  e.preventDefault();
  const settings = Object.fromEntries(new FormData(e.target).entries());
  const res = await apiPost({ action: 'saveSettings', settings });
  if (res.ok) {
    state.pengaturan = res.pengaturan;
    applySettingsHeader();
    showToast('Pengaturan disimpan!');
  } else {
    showToast('Gagal: ' + res.error);
  }
}

function downloadCSV(filename, rows) {
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

function exportCustomersCSV() {
  const rows = [['No_WA', 'Nama', 'Kunjungan', 'Total_Belanja', 'Terakhir_Order'],
    ...state.customers.map((c) => [c.No_WA, c.Nama_Terakhir, c.Jumlah_Kunjungan, c.Total_Belanja, c.Tanggal_Terakhir_Order])];
  downloadCSV('pelanggan-bazaar-pro.csv', rows);
}

function exportOrdersCSV() {
  const rows = [['ID_Order', 'Antrian', 'Waktu', 'Nama', 'No_WA', 'Total', 'Metode', 'Status_Bayar', 'Status_Pesanan'],
    ...state.orders.map((o) => [o.ID_Order, o.Nomor_Antrian, o.Waktu, o.Nama_Pemesan, o.No_WA, o.Total_Bayar, o.Metode_Bayar, o.Status_Bayar, o.Status_Pesanan])];
  downloadCSV('laporan-bazaar-pro.csv', rows);
}
