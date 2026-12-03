(() => {
  // ================= config =================
  // Public web config of the Firebase project (not secret; access is enforced by Firestore rules)
  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyCRLearBnbWERPEbpLiKsELzrrCHXXKx04',
    authDomain: 'tablero-de-tareas-516609.firebaseapp.com',
    projectId: 'tablero-de-tareas-516609',
    storageBucket: 'tablero-de-tareas-516609.firebasestorage.app',
    messagingSenderId: '865321585097',
    appId: '1:865321585097:web:a3b7db34bb2b8c47c50018',
  };
  const FB_SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';

  const STATUSES = [
    { id: 'pendiente', label: 'Pendiente', color: 'var(--todo)' },
    { id: 'curso', label: 'En curso', color: 'var(--doing)' },
    { id: 'hecho', label: 'Hecho', color: 'var(--done)' },
  ];
  const PRIO = { alta: 'Alta', media: 'Media', baja: 'Baja' };
  const COLORS = [
    { id: 'rojo', label: 'Rojo' }, { id: 'naranja', label: 'Naranja' }, { id: 'amarillo', label: 'Amarillo' }, { id: 'verde', label: 'Verde' },
    { id: 'turquesa', label: 'Turquesa' }, { id: 'azul', label: 'Azul' }, { id: 'morado', label: 'Morado' }, { id: 'rosa', label: 'Rosa' },
  ];
  const COLOR_IDS = COLORS.map((c) => c.id);
  const cvar = (id) => 'var(--c-' + id + ')';
  const MAX_IMG_SIDE = 1600;
  const MAX_IMG_CHARS = 900000; // Firestore documents are limited to 1 MiB
  const $ = (id) => document.getElementById(id);
  const DEMO = new URLSearchParams(location.search).has('demo');
  const FINE_POINTER = window.matchMedia('(pointer: fine)').matches;

  // ================= skins =================
  const SKINS = {
    '': { theme: '#3446c9', fonts: '' },
    linear: { theme: '#08090a', fonts: 'family=Inter:wght@300..700&family=JetBrains+Mono:wght@400;500' },
    things: { theme: '#f2f5f7', fonts: '' },
    raycast: { theme: '#050607', fonts: 'family=Inter:wght@300..700&family=Geist+Mono:wght@400;500' },
    te: { theme: '#f6f8f7', fonts: 'family=Inter:wght@300..700' },
  };
  function applySkin(s, save) {
    if (!(s in SKINS)) s = '';
    if (s) document.documentElement.dataset.skin = s; else delete document.documentElement.dataset.skin;
    const f = SKINS[s].fonts;
    if (f && !document.querySelector('link[data-skin-font="' + s + '"]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.skinFont = s;
      l.href = 'https://fonts.googleapis.com/css2?' + f + '&display=swap'; document.head.appendChild(l);
    }
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = SKINS[s].theme;
    $('skinSel').value = s;
    if (save) { try { localStorage.setItem('tablero.skin', s); } catch (e) {} }
  }
  applySkin(document.documentElement.dataset.skin || '', false);
  $('skinSel').addEventListener('change', (e) => applySkin(e.target.value, true));

  // ================= state =================
  // mode: 'local' (this device only) or 'cloud' (Firestore, real time)
  let mode = 'local';
  let state = { tasks: [], colors: {} };
  let meta = { email: '', cloudUid: '', migratedUid: '' };
  const filters = { q: '', prio: '', tag: '', color: '', recent: true };
  let editingId = null, quickOpen = null, dragId = null, activeLane = 'pendiente';
  let draftImages = [], originalImages = [];

  // ================= utils =================
  const pad = (n) => String(n).padStart(2, '0');
  const isoDay = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayISO = () => isoDay(new Date());
  const nowISO = () => new Date().toISOString();
  const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return isoDay(new Date(y, m - 1, d + n)); };
  const fmtShort = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); };
  const newId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const colorLabel = (id) => { const c = COLORS.find((x) => x.id === id); return c ? (state.colors[id] || c.label) : ''; };
  $('today').textContent = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  let toastT;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2800); }
  function banner(msg, btnText, onClick) {
    $('banner').hidden = !msg; $('bannerText').textContent = msg || '';
    const b = $('bannerBtn'); b.hidden = !btnText; b.textContent = btnText || ''; b.onclick = onClick || null;
  }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function confirmBox(title, text, yesLabel) {
    return new Promise((resolve) => {
      const d = $('cfm'); $('cfmTitle').textContent = title; $('cfmText').textContent = text; $('cfmYes').textContent = yesLabel || 'Confirmar';
      const done = (v) => { $('cfmYes').onclick = $('cfmNo').onclick = null; d.onclose = null; if (d.open) d.close(); resolve(v); };
      $('cfmYes').onclick = () => done(true); $('cfmNo').onclick = () => done(false); d.onclose = () => done(false);
      d.showModal();
    });
  }
  function downloadBlob(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const blobToDataURL = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const dataURLToBlob = async (u) => (await fetch(u)).blob();

  // ================= validation =================
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const str = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);
  function cleanImageMeta(i) {
    if (!i || typeof i !== 'object' || typeof i.id !== 'string' || !i.id) return null;
    return { id: i.id.slice(0, 80), name: str(i.name, 200) || 'imagen', mime: /^image\//.test(i.mime || '') ? i.mime : 'image/jpeg' };
  }
  function cleanTask(t) {
    if (!t || typeof t !== 'object') return null;
    return {
      id: str(t.id, 80) || newId(), title: str(t.title, 200), notes: str(t.notes, 4000),
      status: ['pendiente', 'curso', 'hecho'].includes(t.status) ? t.status : 'pendiente',
      priority: ['alta', 'media', 'baja'].includes(t.priority) ? t.priority : 'media',
      due: ISO_DAY.test(t.due || '') ? t.due : '', tag: str(t.tag, 40),
      color: COLOR_IDS.includes(t.color) ? t.color : '',
      images: Array.isArray(t.images) ? t.images.map(cleanImageMeta).filter(Boolean) : [],
      order: Number.isFinite(t.order) ? t.order : 0,
      createdAt: str(t.createdAt, 40) || nowISO(), updatedAt: str(t.updatedAt, 40) || nowISO(),
      doneAt: ISO_DAY.test(t.doneAt || '') ? t.doneAt : '',
    };
  }
  function cleanColors(c) {
    const out = {};
    if (c && typeof c === 'object') COLOR_IDS.forEach((id) => { if (typeof c[id] === 'string' && c[id].trim()) out[id] = c[id].trim().slice(0, 30); });
    return out;
  }
  function cleanLocalState(d) {
    if (!d || !Array.isArray(d.tasks)) return { tasks: [], colors: {} };
    return { tasks: d.tasks.filter((t) => t && !t.deletedAt).map(cleanTask).filter(Boolean), colors: cleanColors(d.colors) };
  }

  // ================= IndexedDB (local mode + image cache) =================
  let dbp = null;
  function idb() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open('tablero-tareas-app', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('imgs'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function store(name, op, k, v) {
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction(name, op === 'get' ? 'readonly' : 'readwrite'); const st = tx.objectStore(name);
      const q = op === 'get' ? st.get(k) : op === 'del' ? st.delete(k) : st.put(v, k);
      tx.oncomplete = () => res(q.result); tx.onerror = () => rej(tx.error);
    });
  }
  const imgGet = (id) => store('imgs', 'get', id).catch(() => null);
  const imgPut = (id, blob) => store('imgs', 'put', id, blob).catch(() => {});
  let saveChain = Promise.resolve();
  function saveLocal() {
    const snap = { tasks: state.tasks, colors: state.colors };
    saveChain = saveChain.then(() => store('kv', 'put', 'state', snap)).catch(() => toast('No se pudo guardar en el dispositivo'));
    return saveChain;
  }
  function saveMeta() { return store('kv', 'get', 'meta').then((old) => store('kv', 'put', 'meta', Object.assign({}, old || {}, meta))).catch(() => {}); }
  const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('tablero-tareas-app') : null;

  // ================= Firebase =================
  let fb = null, fbPromise = null, user = null;
  let tasksCol = null, imagesCol = null, settingsRef = null, unsubs = [];
  let cloudLoaded = false, pendingWrites = false, cloudError = false;
  function loadFirebase() {
    if (fb) return Promise.resolve(fb);
    if (!fbPromise) fbPromise = Promise.all([
      import(FB_SDK + 'firebase-app.js'), import(FB_SDK + 'firebase-auth.js'), import(FB_SDK + 'firebase-firestore.js'),
    ]).then(([A0, A, F]) => {
      const app = A0.initializeApp(FIREBASE_CONFIG);
      const auth = A.getAuth(app);
      let db;
      try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
      catch (e) { db = F.getFirestore(app); }
      fb = { app, auth, db, A, F };
      return fb;
    }).catch((e) => { fbPromise = null; throw e; });
    return fbPromise;
  }
  function writeErr(e) {
    console.warn('firestore', e);
    if (e && e.code === 'resource-exhausted') toast('Se ha alcanzado el límite gratuito de hoy. Inténtalo mañana.');
    else toast('No se pudo guardar en la nube');
  }
  async function signIn() {
    if (!navigator.onLine) { toast('Necesitas conexión para iniciar sesión'); return; }
    try {
      setSync('busy', 'Conectando…');
      const { auth, A } = await loadFirebase();
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try { await A.signInWithPopup(auth, provider); }
      catch (e) {
        if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) await A.signInWithRedirect(auth, provider);
        else throw e;
      }
    } catch (e) {
      updateSyncStatus();
      if (e && e.code === 'auth/popup-closed-by-user') toast('Se cerró la ventana de Google');
      else if (e && e.code === 'auth/unauthorized-domain') toast('Este dominio no está autorizado en Firebase');
      else toast('No se pudo iniciar sesión');
    }
  }
  async function signOutCloud() {
    const ok = await confirmBox('Cerrar sesión', 'Tus tareas seguirán guardadas en la nube. En este dispositivo dejarán de verse hasta que vuelvas a iniciar sesión.', 'Cerrar sesión');
    if (!ok || !fb) return;
    await fb.A.signOut(fb.auth);
    meta.cloudUid = ''; meta.email = ''; await saveMeta();
    toast('Sesión cerrada');
  }
  function stopCloud() {
    unsubs.forEach((u) => { try { u(); } catch (e) {} }); unsubs = [];
    tasksCol = imagesCol = settingsRef = null; cloudLoaded = false;
  }
  async function startCloud(u) {
    const F = fb.F;
    user = u; mode = 'cloud';
    meta.email = u.email || ''; meta.cloudUid = u.uid; saveMeta();
    const base = F.doc(fb.db, 'users', u.uid);
    tasksCol = F.collection(base, 'tasks');
    imagesCol = F.collection(base, 'images');
    settingsRef = F.doc(base, 'meta', 'settings');
    banner('');
    if (meta.migratedUid !== u.uid && localTasks.length) await migrateLocal();
    unsubs.push(F.onSnapshot(tasksCol, { includeMetadataChanges: true }, (snap) => {
      state.tasks = snap.docs.map((d) => cleanTask(Object.assign({}, d.data(), { id: d.id }))).filter(Boolean);
      pendingWrites = snap.metadata.hasPendingWrites; cloudLoaded = true; cloudError = false;
      if (!dragId) render();
      updateSyncStatus();
    }, (e) => { console.warn(e); cloudError = true; updateSyncStatus(); }));
    unsubs.push(F.onSnapshot(settingsRef, (snap) => {
      const d = snap.data(); state.colors = cleanColors(d && d.colors); if (!dragId) render();
    }, () => {}));
    updateSyncStatus();
  }
  // First sign-in on a device: upload what was stored locally (keeps the newest version of each task)
  let localTasks = [], localColors = {};
  async function migrateLocal() {
    const F = fb.F;
    banner('Subiendo tus tareas de este dispositivo a la nube…');
    try {
      const existing = await F.getDocs(tasksCol);
      const ex = new Map(existing.docs.map((d) => [d.id, d.data()]));
      let n = 0, lostImgs = 0;
      for (const t of localTasks) {
        const r = ex.get(t.id);
        if (r && String(r.updatedAt || '') >= String(t.updatedAt || '')) continue;
        const images = [];
        for (const im of t.images) {
          const blob = await imgGet(im.id);
          if (blob) { try { await putImageDoc(im, blob, false); images.push(im); } catch (e) { lostImgs++; } }
          else lostImgs++;
        }
        F.setDoc(F.doc(tasksCol, t.id), Object.assign({}, t, { images })).catch(writeErr);
        n++;
      }
      if (Object.keys(localColors).length) {
        const s = await F.getDoc(settingsRef).catch(() => null);
        if (!s || !s.exists()) F.setDoc(settingsRef, { colors: localColors }).catch(writeErr);
      }
      meta.migratedUid = user.uid; await saveMeta();
      await store('kv', 'put', 'state', { tasks: [], colors: {} }).catch(() => {});
      localTasks = []; localColors = {};
      banner('');
      if (n) toast(n + ' tareas subidas a la nube' + (lostImgs ? ' (' + lostImgs + ' imágenes no estaban en este dispositivo)' : ''));
    } catch (e) {
      console.warn('migrate', e);
      banner('No se pudieron subir las tareas de este dispositivo. Se reintentará la próxima vez.');
    }
  }

  // ================= sync status =================
  function setSync(st, text) {
    const b = $('syncBtn'); b.dataset.state = st;
    $('syncText').textContent = text || '';
  }
  function updateSyncStatus() {
    $('mLogin').hidden = mode === 'cloud';
    $('mLogout').hidden = mode !== 'cloud';
    $('who').hidden = !(mode === 'cloud' && meta.email); $('who').textContent = meta.email ? 'Sesión: ' + meta.email : '';
    if (DEMO) { setSync('off', 'Modo demo'); return; }
    if (mode !== 'cloud') { setSync('off', 'Iniciar sesión'); return; }
    if (!navigator.onLine) { setSync('offline', 'Sin conexión · se guardará al volver'); return; }
    if (cloudError) { setSync('error', 'Error de conexión'); return; }
    if (!cloudLoaded) { setSync('busy', 'Cargando…'); return; }
    if (pendingWrites) { setSync('busy', 'Guardando…'); return; }
    setSync('ok', 'Sincronizado');
  }

  // ================= data operations =================
  function localChanged() {
    saveLocal().then(() => { if (bc) bc.postMessage('changed'); });
    render();
  }
  function taskRef(id) { return fb.F.doc(tasksCol, id); }
  function opCreate(t) {
    if (DEMO) { state.tasks.push(t); render(); return; }
    if (mode === 'cloud') { state.tasks.push(t); render(); fb.F.setDoc(taskRef(t.id), t).catch(writeErr); }
    else { state.tasks.push(t); localChanged(); }
  }
  function opUpdate(id, patch) {
    const t = state.tasks.find((x) => x.id === id); if (!t) return;
    patch.updatedAt = nowISO();
    Object.assign(t, patch);
    if (DEMO) { render(); return; }
    if (mode === 'cloud') { render(); fb.F.updateDoc(taskRef(id), patch).catch(writeErr); }
    else localChanged();
  }
  function opDelete(id) {
    const t = state.tasks.find((x) => x.id === id); if (!t) return;
    state.tasks = state.tasks.filter((x) => x.id !== id);
    if (DEMO) { render(); return; }
    if (mode === 'cloud') {
      render();
      fb.F.deleteDoc(taskRef(id)).catch(writeErr);
      t.images.forEach((im) => fb.F.deleteDoc(fb.F.doc(imagesCol, im.id)).catch(() => {}));
    } else localChanged();
  }
  function opColors(colors) {
    state.colors = colors;
    if (DEMO) { render(); return; }
    if (mode === 'cloud') { render(); fb.F.setDoc(settingsRef, { colors }, { merge: false }).catch(writeErr); }
    else localChanged();
  }

  // ================= images =================
  async function shrinkDataURL(blob, maxSide, quality) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const w = img.naturalWidth || 800, h = img.naturalHeight || 600;
      const s = Math.min(1, maxSide / Math.max(w, h));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
      const ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', quality);
    } finally { URL.revokeObjectURL(url); }
  }
  // Store one image as its own Firestore document (base64), shrinking it until it fits
  async function putImageDoc(im, blob, background) {
    let data = await blobToDataURL(blob);
    let side = 1600, q = 0.85;
    while (data.length > MAX_IMG_CHARS && side >= 400) { data = await shrinkDataURL(blob, side, q); side = Math.round(side * 0.75); q = Math.max(0.6, q - 0.08); }
    if (data.length > MAX_IMG_CHARS) throw new Error('too-big');
    const p = fb.F.setDoc(fb.F.doc(imagesCol, im.id), { name: im.name, mime: data.slice(5, data.indexOf(';')), data, createdAt: nowISO() });
    if (background) p.catch(writeErr); else await Promise.race([p, new Promise((r) => setTimeout(r, 4000))]);
  }
  const urlCache = new Map();
  async function imageBlob(im) {
    let b = await imgGet(im.id);
    if (!b && mode === 'cloud' && imagesCol) {
      try {
        const s = await fb.F.getDoc(fb.F.doc(imagesCol, im.id));
        const d = s.exists() ? s.data() : null;
        if (d && typeof d.data === 'string' && /^data:image\//.test(d.data)) { b = await dataURLToBlob(d.data); await imgPut(im.id, b); }
      } catch (e) { b = null; }
    }
    return b;
  }
  async function imageURL(im) {
    if (urlCache.has(im.id)) return urlCache.get(im.id);
    const blob = await imageBlob(im);
    if (!blob) return null;
    const u = URL.createObjectURL(blob); urlCache.set(im.id, u); return u;
  }
  async function resizeImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const w = img.naturalWidth || 800, h = img.naturalHeight || 600;
      const s = Math.min(1, MAX_IMG_SIDE / Math.max(w, h));
      const cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
      const c = document.createElement('canvas'); c.width = cw; c.height = ch;
      const ctx = c.getContext('2d');
      const keepPng = file.type === 'image/png' && file.size < 600000;
      if (!keepPng) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch); }
      ctx.drawImage(img, 0, 0, cw, ch);
      const mime = keepPng ? 'image/png' : 'image/jpeg';
      const blob = await new Promise((res) => c.toBlob(res, mime, 0.85));
      const base = (file.name || 'captura').replace(/\.[^.]+$/, '') || 'captura';
      return { blob, mime, name: base + (keepPng ? '.png' : '.jpg') };
    } finally { URL.revokeObjectURL(url); }
  }
  async function addImageFiles(files) {
    const list = [...files].filter((f) => /^image\//.test(f.type));
    if (!list.length) { toast('Solo se pueden adjuntar imágenes'); return; }
    for (const f of list) {
      try {
        const r = await resizeImage(f); const id = newId();
        await imgPut(id, r.blob);
        draftImages.push({ id, name: r.name, mime: r.mime });
      } catch (e) { toast('No se pudo leer ' + (f.name || 'la imagen')); }
    }
    renderDraftImages();
  }
  function renderDraftImages() {
    const box = $('eImgs');
    box.replaceChildren(...draftImages.map((im, i) => {
      const th = el('div', 'thumb');
      const open = el('button', 'open', 'Cargando…'); open.type = 'button'; open.setAttribute('aria-label', 'Ver ' + im.name);
      open.addEventListener('click', () => openViewer(draftImages, i));
      imageURL(im).then((u) => {
        if (u) { const img = document.createElement('img'); img.src = u; img.alt = im.name; open.replaceChildren(img); }
        else open.textContent = 'No disponible';
      });
      const rm = el('button', 'rm', '×'); rm.type = 'button'; rm.setAttribute('aria-label', 'Quitar ' + im.name);
      rm.addEventListener('click', () => { draftImages.splice(i, 1); renderDraftImages(); });
      th.append(open, rm); return th;
    }));
    box.hidden = !draftImages.length;
  }
  let vList = [], vIdx = 0;
  function openViewer(list, i) { vList = list; vIdx = i; showViewer(); if (!$('viewer').open) $('viewer').showModal(); }
  async function showViewer() {
    const im = vList[vIdx]; if (!im) return;
    $('vName').textContent = im.name + (vList.length > 1 ? '  ·  ' + (vIdx + 1) + ' de ' + vList.length : '');
    $('vPrev').hidden = $('vNext').hidden = vList.length < 2;
    $('vImg').removeAttribute('src');
    const u = await imageURL(im);
    if (vList[vIdx] === im) { if (u) { $('vImg').src = u; $('vImg').alt = im.name; } else $('vName').textContent = im.name + ' · no disponible'; }
  }
  $('vPrev').addEventListener('click', () => { vIdx = (vIdx - 1 + vList.length) % vList.length; showViewer(); });
  $('vNext').addEventListener('click', () => { vIdx = (vIdx + 1) % vList.length; showViewer(); });
  $('vClose').addEventListener('click', () => $('viewer').close());
  $('vSave').addEventListener('click', async () => { const im = vList[vIdx]; if (!im) return; const b = await imageBlob(im); if (b) downloadBlob(b, im.name); else toast('Imagen no disponible'); });
  $('viewer').addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') $('vPrev').click(); if (e.key === 'ArrowRight') $('vNext').click(); });

  // ================= task helpers =================
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt));
  const inLane = (s) => state.tasks.filter((t) => t.status === s).sort(byOrder);
  const bottomOrder = (s) => { const l = inLane(s); return l.length ? (l[l.length - 1].order ?? 0) + 1 : 0; };
  function statusPatch(t, status) {
    const p = { status };
    if (status === 'hecho' && t.status !== 'hecho') p.doneAt = todayISO();
    if (status !== 'hecho') p.doneAt = '';
    return p;
  }
  function createTask(data) {
    const now = nowISO();
    const body = Object.assign({ id: newId(), title: '', notes: '', status: 'pendiente', priority: 'media', due: '', tag: '', color: '', images: [], order: 0, createdAt: now, updatedAt: now, doneAt: '' }, data);
    if (body.status === 'hecho' && !body.doneAt) body.doneAt = todayISO();
    opCreate(body); toast('Tarea creada');
    return body;
  }
  function moveTo(id, status) {
    const t = state.tasks.find((x) => x.id === id); if (!t || t.status === status) return;
    const p = statusPatch(t, status); p.order = bottomOrder(status);
    opUpdate(id, p);
    toast('Movida a «' + STATUSES.find((s) => s.id === status).label + '»');
  }

  // ================= filtering =================
  function visible(t) {
    if (filters.prio && t.priority !== filters.prio) return false;
    if (filters.tag && (t.tag || '') !== filters.tag) return false;
    if (filters.color && t.color !== filters.color) return false;
    if (filters.q) {
      const s = filters.q.toLowerCase();
      if (![t.title, t.notes, t.tag, t.color ? colorLabel(t.color) : ''].some((v) => String(v || '').toLowerCase().includes(s))) return false;
    }
    if (filters.recent && t.status === 'hecho' && t.doneAt && t.doneAt < addDays(todayISO(), -14)) return false;
    return true;
  }

  // ================= render =================
  function renderSummary() {
    const today = todayISO(), week = addDays(today, 7), weekAgo = addDays(today, -7);
    const all = state.tasks; const open = all.filter((t) => t.status !== 'hecho');
    $('sTodo').textContent = all.filter((t) => t.status === 'pendiente').length;
    $('sDoing').textContent = all.filter((t) => t.status === 'curso').length;
    $('sDone').textContent = all.filter((t) => t.status === 'hecho' && t.doneAt && t.doneAt >= weekAgo).length;
    const over = open.filter((t) => t.due && t.due < today).length;
    $('sOver').textContent = over; $('overdueBox').classList.toggle('alert', over > 0);
    $('sWeek').textContent = open.filter((t) => t.due && t.due >= today && t.due <= week).length;
  }
  function renderTags() {
    const tags = [...new Set(state.tasks.map((t) => t.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const sel = $('fTag'); const cur = sel.value;
    const first = el('option', null, 'Todos los proyectos'); first.value = '';
    sel.replaceChildren(first, ...tags.map((t) => { const o = el('option', null, t); o.value = t; return o; }));
    sel.value = tags.includes(cur) ? cur : ''; filters.tag = sel.value;
    $('tagList').replaceChildren(...tags.map((t) => { const o = document.createElement('option'); o.value = t; return o; }));
  }
  function renderLegend() {
    const used = new Set(state.tasks.map((t) => t.color).filter(Boolean));
    const shown = COLORS.filter((c) => state.colors[c.id] || used.has(c.id));
    if (filters.color && !shown.some((c) => c.id === filters.color)) filters.color = '';
    const items = shown.map((c) => {
      const b = el('button', 'legend-item' + (filters.color === c.id ? ' active' : '')); b.type = 'button';
      b.style.setProperty('--sw', cvar(c.id));
      b.setAttribute('aria-pressed', filters.color === c.id ? 'true' : 'false');
      b.title = filters.color === c.id ? 'Quitar filtro' : 'Ver solo este color';
      b.append(el('span', 'sw'), document.createTextNode(colorLabel(c.id)));
      b.addEventListener('click', () => { filters.color = filters.color === c.id ? '' : c.id; render(); });
      return b;
    });
    const edit = el('button', 'btn ghost small edit', shown.length ? 'Editar colores' : 'Definir códigos de colores'); edit.type = 'button';
    edit.addEventListener('click', openColors);
    $('legend').replaceChildren(...items, edit);
  }

  // ---- phone lanes: swipe carousel + tab indicator ----
  const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
  const tabInd = el('span', 'tab-ind');
  function laneStep() {
    const lanes = $('board').querySelectorAll('.lane');
    return lanes.length > 1 ? lanes[1].offsetLeft - lanes[0].offsetLeft : $('board').clientWidth;
  }
  function laneIndex(id) { return Math.max(0, STATUSES.findIndex((s) => s.id === id)); }
  function scrollToLane(i, smooth) { $('board').scrollTo({ left: i * laneStep(), behavior: smooth ? 'smooth' : 'auto' }); }
  function updateIndicator() {
    if (!isPhone()) return;
    const btns = [...$('laneTabs').querySelectorAll('button')]; if (!btns.length) return;
    const step = laneStep() || 1;
    const p = Math.max(0, Math.min(btns.length - 1, $('board').scrollLeft / step));
    const i = Math.min(btns.length - 1, Math.floor(p)), f = p - i;
    const a = btns[i], b = btns[Math.min(i + 1, btns.length - 1)];
    const x = a.offsetLeft + (b.offsetLeft - a.offsetLeft) * f;
    const w = a.offsetWidth + (b.offsetWidth - a.offsetWidth) * f;
    tabInd.style.transform = 'translateX(' + x + 'px)'; tabInd.style.width = w + 'px';
    const idx = Math.round(p);
    btns.forEach((btn, k) => btn.setAttribute('aria-selected', k === idx ? 'true' : 'false'));
    activeLane = STATUSES[idx].id;
  }
  let laneSaveT = null, indRaf = 0;
  $('board').addEventListener('scroll', () => {
    if (!indRaf) indRaf = requestAnimationFrame(() => { indRaf = 0; updateIndicator(); });
    clearTimeout(laneSaveT);
    laneSaveT = setTimeout(() => { try { localStorage.setItem('tablero.lane', activeLane); } catch (e) {} }, 200);
  }, { passive: true });
  window.addEventListener('resize', () => { if (isPhone()) { scrollToLane(laneIndex(activeLane), false); updateIndicator(); } });
  function renderTabs() {
    $('laneTabs').replaceChildren(tabInd, ...STATUSES.map((s, i) => {
      const b = el('button'); b.type = 'button'; b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', activeLane === s.id ? 'true' : 'false');
      const d = el('span', 'dot'); d.style.background = s.color;
      b.append(d, document.createTextNode(s.label), el('span', 'n', String(inLane(s.id).filter(visible).length)));
      b.addEventListener('click', () => { quickOpen = null; scrollToLane(i, true); });
      return b;
    }));
  }
  function cardFor(t) {
    const today = todayISO();
    const c = el('article', 'card' + (t.status === 'hecho' ? ' done' : '') + (t.color ? ' colored' : ''));
    c.dataset.id = t.id; c.draggable = FINE_POINTER;
    if (t.color) c.style.setProperty('--card-c', cvar(t.color));
    const title = el('button', 'title', t.title || '(sin título)'); title.type = 'button';
    title.addEventListener('click', () => openEditor(t.id));
    c.appendChild(title);
    if (t.notes) c.appendChild(el('div', 'notes', t.notes));
    const meta_ = el('div', 'meta');
    if (t.color && state.colors[t.color]) meta_.appendChild(el('span', 'chip color', state.colors[t.color]));
    meta_.appendChild(el('span', 'chip prio-' + t.priority, PRIO[t.priority] || 'Media'));
    if (t.tag) { const g = el('span', 'chip tag', t.tag); g.title = t.tag; meta_.appendChild(g); }
    if (t.due && t.status !== 'hecho') {
      let cls = 'chip due', txt = fmtShort(t.due);
      if (t.due < today) { cls += ' overdue'; txt = 'Vencida · ' + txt; }
      else if (t.due === today) { cls += ' today'; txt = 'Hoy'; }
      meta_.appendChild(el('span', cls, txt));
    }
    if (t.images.length) meta_.appendChild(el('span', 'chip img', t.images.length === 1 ? '1 imagen' : t.images.length + ' imágenes'));
    c.appendChild(meta_);
    const actions = el('div', 'card-actions');
    const idx = STATUSES.findIndex((s) => s.id === t.status);
    const prev = STATUSES[idx - 1], next = STATUSES[idx + 1];
    const left = el('button', 'mv', prev ? '‹ ' + prev.label : ''); left.type = 'button'; left.hidden = !prev;
    if (prev) { left.setAttribute('aria-label', 'Mover a ' + prev.label); left.addEventListener('click', () => moveTo(t.id, prev.id)); }
    const right = el('button', 'mv', next ? next.label + ' ›' : ''); right.type = 'button'; right.hidden = !next;
    if (next) { right.setAttribute('aria-label', 'Mover a ' + next.label); right.addEventListener('click', () => moveTo(t.id, next.id)); }
    const mid = t.status === 'hecho' && t.doneAt ? el('span', 'stamp', '✓ ' + fmtShort(t.doneAt)) : el('span');
    actions.append(left, mid, right);
    c.appendChild(actions);
    c.addEventListener('dragstart', (e) => { dragId = t.id; c.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; } catch (err) {} });
    c.addEventListener('dragend', () => { dragId = null; c.classList.remove('dragging'); clearMarkers(); render(); });
    return c;
  }
  function render() {
    renderSummary(); renderTags(); renderLegend(); renderTabs();
    const board = $('board');
    const qOld = quickOpen ? document.getElementById('quick-' + quickOpen) : null;
    const qVal = qOld ? qOld.value : '', qFocus = qOld && document.activeElement === qOld;
    const prevLeft = board.scrollLeft;
    const prevTops = [...board.querySelectorAll('.lane-body')].map((b) => b.scrollTop);
    const firstPaint = !board.children.length;
    board.replaceChildren();
    const loading = mode === 'cloud' && !cloudLoaded;
    STATUSES.forEach((s) => {
      const lane = el('section', 'lane' + (activeLane === s.id ? ' active' : '')); lane.style.setProperty('--lane-c', s.color);
      const all = inLane(s.id); const list = all.filter(visible);
      if (s.id === 'hecho') list.sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')) || byOrder(a, b));
      const head = el('div', 'lane-head');
      const h = el('h2'); const d = el('span', 'dot'); d.style.background = s.color; h.append(d, document.createTextNode(s.label));
      head.append(h, el('span', 'count', list.length === all.length ? String(all.length) : list.length + ' / ' + all.length));
      lane.appendChild(head);
      const body = el('div', 'lane-body');
      if (loading) body.appendChild(el('div', 'lane-empty', 'Cargando tareas…'));
      else if (!list.length) {
        const msg = all.length ? 'Ninguna tarea coincide con los filtros' :
          s.id === 'pendiente' ? 'Sin tareas pendientes. Añade una con «+ Añadir tarea».' :
          s.id === 'curso' ? 'Aquí irá lo que estés haciendo ahora.' : 'Aquí aparecerá lo que termines.';
        body.appendChild(el('div', 'lane-empty', msg));
      } else list.forEach((t) => body.appendChild(cardFor(t)));
      wireDrop(body, s.id);
      lane.appendChild(body);
      if (s.id !== 'hecho' && !loading) lane.appendChild(quickAdd(s.id));
      board.appendChild(lane);
    });
    board.querySelectorAll('.lane-body').forEach((b, i) => { if (prevTops[i]) b.scrollTop = prevTops[i]; });
    if (firstPaint) { if (isPhone()) scrollToLane(laneIndex(activeLane), false); }
    else board.scrollLeft = prevLeft;
    updateIndicator();
    const qNew = quickOpen ? document.getElementById('quick-' + quickOpen) : null;
    if (qNew && qOld) { qNew.value = qVal; if (qFocus) qNew.focus({ preventScroll: true }); }
    const nf = [filters.q, filters.prio, filters.tag, filters.color].filter(Boolean).length;
    $('fCount').hidden = !nf; $('fCount').textContent = String(nf);
  }
  function quickAdd(status) {
    const wrap = el('div', 'quick');
    if (quickOpen !== status) {
      const b = el('button', 'quick-btn', '+ Añadir tarea'); b.type = 'button';
      b.addEventListener('click', () => { quickOpen = status; render(); const ta = document.getElementById('quick-' + status); if (ta) ta.focus(); });
      wrap.appendChild(b); return wrap;
    }
    const f = el('form', 'quick-form');
    const ta = el('textarea'); ta.id = 'quick-' + status; ta.placeholder = 'Escribe la tarea y pulsa Intro'; ta.maxLength = 200; ta.setAttribute('aria-label', 'Nueva tarea');
    const row = el('div', 'row');
    const ok = el('button', 'btn primary', 'Añadir'); ok.type = 'submit';
    const no = el('button', 'btn ghost', 'Cancelar'); no.type = 'button';
    row.append(ok, no); f.append(ta, row);
    const submit = () => {
      const title = ta.value.trim();
      if (!title) { quickOpen = null; render(); return; }
      ta.value = '';
      createTask({ title, status, order: bottomOrder(status) });
      const n = document.getElementById('quick-' + status); if (n) { n.value = ''; n.focus(); }
    };
    f.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
      if (e.key === 'Escape') { quickOpen = null; render(); }
    });
    no.addEventListener('click', () => { quickOpen = null; render(); });
    wrap.appendChild(f); return wrap;
  }

  // ================= drag & drop =================
  function clearMarkers() {
    document.querySelectorAll('.drop-marker').forEach((m) => m.remove());
    document.querySelectorAll('.lane-body.over').forEach((b) => b.classList.remove('over'));
  }
  function cardBelow(body, y) {
    for (const c of body.querySelectorAll('.card:not(.dragging)')) { const r = c.getBoundingClientRect(); if (y < r.top + r.height / 2) return c; }
    return null;
  }
  function wireDrop(body, status) {
    body.addEventListener('dragover', (e) => {
      if (!dragId) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
      document.querySelectorAll('.lane-body.over').forEach((b) => { if (b !== body) b.classList.remove('over'); });
      body.classList.add('over');
      const m = body.querySelector('.drop-marker') || el('div', 'drop-marker');
      const before = cardBelow(body, e.clientY);
      if (before) { if (m.nextSibling !== before) body.insertBefore(m, before); }
      else if (body.lastChild !== m) body.appendChild(m);
      document.querySelectorAll('.drop-marker').forEach((x) => { if (x !== m) x.remove(); });
    });
    body.addEventListener('dragleave', (e) => {
      if (!body.contains(e.relatedTarget)) { body.classList.remove('over'); const m = body.querySelector('.drop-marker'); if (m) m.remove(); }
    });
    body.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      const id = dragId; const before = cardBelow(body, e.clientY);
      clearMarkers(); dragId = null;
      const t = state.tasks.find((x) => x.id === id); if (!t) return;
      const lane = inLane(status).filter((x) => x.id !== id);
      let order;
      if (before) {
        const bi = lane.findIndex((x) => x.id === before.dataset.id);
        const nx = lane[bi], pv = lane[bi - 1];
        order = pv ? ((pv.order ?? 0) + (nx.order ?? 0)) / 2 : (nx.order ?? 0) - 1;
      } else order = lane.length ? (lane[lane.length - 1].order ?? 0) + 1 : 0;
      if (t.status === status && t.order === order) { render(); return; }
      const p = statusPatch(t, status); p.order = order;
      opUpdate(id, p);
    });
  }
  window.addEventListener('dragover', (e) => { if (!dragId) e.preventDefault(); });
  window.addEventListener('drop', (e) => { if (!dragId) e.preventDefault(); });

  // ================= editor =================
  const dlg = $('dlg');
  function renderColorPicker(selected) {
    const opts = [{ id: '', label: 'Sin color' }].concat(COLORS);
    $('eColors').replaceChildren(...opts.map((c) => {
      const lab = el('label', 'swatch' + (c.id ? '' : ' none'));
      const inp = document.createElement('input'); inp.type = 'radio'; inp.name = 'eColor'; inp.value = c.id; inp.checked = c.id === selected;
      const sp = el('span'); const i = document.createElement('i'); if (c.id) sp.style.setProperty('--sw', cvar(c.id));
      sp.append(i, document.createTextNode(c.id ? colorLabel(c.id) : 'Sin color'));
      lab.append(inp, sp); return lab;
    }));
  }
  function openEditor(id) {
    editingId = id || null;
    const t = id ? state.tasks.find((x) => x.id === id) : null;
    $('dlgTitle').textContent = t ? 'Editar tarea' : 'Nueva tarea';
    $('eTitle').value = t ? t.title : '';
    $('eNotes').value = t ? t.notes : '';
    $('eStatus').value = t ? t.status : (isPhone() ? activeLane : 'pendiente');
    $('ePrio').value = t ? t.priority : 'media';
    $('eDue').value = t ? t.due : '';
    $('eTag').value = t ? t.tag : '';
    renderColorPicker(t ? t.color : '');
    originalImages = t ? t.images.map((im) => Object.assign({}, im)) : [];
    draftImages = originalImages.map((im) => Object.assign({}, im));
    renderDraftImages();
    const stamp = [];
    if (t && t.createdAt) stamp.push('Creada ' + fmtShort(t.createdAt.slice(0, 10)));
    if (t && t.doneAt) stamp.push('Hecha ' + fmtShort(t.doneAt));
    $('eStamp').textContent = stamp.join(' · '); $('eStamp').hidden = !stamp.length;
    const del = $('eDelete'); del.hidden = !t; del.classList.remove('armed'); del.textContent = 'Eliminar';
    dlg.showModal();
    if (FINE_POINTER) setTimeout(() => $('eTitle').focus(), 30);
  }
  function closeEditor() { if (dlg.open) dlg.close(); editingId = null; draftImages = []; originalImages = []; }
  // Only the fields that really changed are sent, so edits made on two devices merge field by field
  function diff(t, data) {
    const p = {};
    Object.keys(data).forEach((k) => { if (JSON.stringify(t[k]) !== JSON.stringify(data[k])) p[k] = data[k]; });
    return p;
  }
  $('dlgForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const picked = dlg.querySelector('input[name="eColor"]:checked');
    const data = {
      title: $('eTitle').value.trim(), notes: $('eNotes').value.trim(), status: $('eStatus').value, priority: $('ePrio').value,
      due: $('eDue').value || '', tag: $('eTag').value.trim(), color: picked ? picked.value : '', images: draftImages.map((im) => Object.assign({}, im)),
    };
    if (!data.title) { $('eTitle').focus(); return; }
    const keep = new Set(draftImages.map((im) => im.id));
    const origIds = new Set(originalImages.map((im) => im.id));
    const removed = originalImages.filter((im) => !keep.has(im.id));
    const added = draftImages.filter((im) => !origIds.has(im.id));
    const id = editingId;
    closeEditor();
    if (id) {
      const t = state.tasks.find((x) => x.id === id);
      if (t) {
        const p = diff(t, data);
        if (t.status !== data.status) { Object.assign(p, statusPatch(t, data.status)); p.order = bottomOrder(data.status); }
        if (Object.keys(p).length) { opUpdate(id, p); toast('Cambios guardados'); }
      }
    } else { data.order = bottomOrder(data.status); createTask(data); }
    if (mode === 'cloud' && !DEMO) {
      removed.forEach((im) => fb.F.deleteDoc(fb.F.doc(imagesCol, im.id)).catch(() => {}));
      for (const im of added) {
        const blob = await imgGet(im.id);
        if (blob) putImageDoc(im, blob, true).catch(() => toast('Una imagen es demasiado grande para la nube'));
      }
    }
  });
  $('eCancel').addEventListener('click', closeEditor);
  $('eDelete').addEventListener('click', () => {
    const b = $('eDelete');
    if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Pulsa otra vez para eliminar'; return; }
    const id = editingId; closeEditor(); if (id) { opDelete(id); toast('Tarea eliminada'); }
  });
  $('newBtn').addEventListener('click', () => openEditor(null));
  $('eAddImg').addEventListener('click', () => { $('eImgInput').value = ''; $('eImgInput').click(); });
  $('eImgInput').addEventListener('change', (e) => { if (e.target.files && e.target.files.length) addImageFiles(e.target.files); });
  dlg.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => /^image\//.test(f.type));
    if (!files.length) return;
    e.preventDefault(); addImageFiles(files);
  });
  const dz = $('eDrop');
  dlg.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); dz.classList.add('over'); } });
  dlg.addEventListener('dragleave', (e) => { if (!dlg.contains(e.relatedTarget)) dz.classList.remove('over'); });
  dlg.addEventListener('drop', (e) => {
    dz.classList.remove('over');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { e.preventDefault(); e.stopPropagation(); addImageFiles(e.dataTransfer.files); }
  });

  // ================= colors =================
  function openColors() {
    $('legendEdit').replaceChildren(...COLORS.map((c) => {
      const row = el('div', 'legend-row');
      const i = document.createElement('i'); i.style.setProperty('--sw', cvar(c.id));
      const inp = document.createElement('input'); inp.id = 'cn-' + c.id; inp.maxLength = 30; inp.value = state.colors[c.id] || '';
      inp.placeholder = 'Qué significa (opcional)'; inp.setAttribute('aria-label', 'Significado del color ' + c.label);
      row.append(i, el('b', null, c.label), inp); return row;
    }));
    $('colorsDlg').showModal();
  }
  $('colorsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const out = {};
    COLORS.forEach((c) => { const v = $('cn-' + c.id).value.trim(); if (v) out[c.id] = v.slice(0, 30); });
    $('colorsDlg').close(); opColors(out); toast('Códigos de colores guardados');
  });
  $('colorsCancel').addEventListener('click', () => $('colorsDlg').close());

  // ================= menu =================
  const closeMenu = () => { $('mainMenu').open = false; };
  document.addEventListener('click', (e) => { const m = $('mainMenu'); if (m.open && !m.contains(e.target)) m.open = false; });
  $('syncBtn').addEventListener('click', () => {
    if (DEMO) return;
    if (mode !== 'cloud') signIn();
    else toast(navigator.onLine ? 'Todo se sincroniza solo, en tiempo real' : 'Sin conexión: los cambios se subirán al volver la red');
  });
  $('mLogin').addEventListener('click', () => { closeMenu(); signIn(); });
  $('mLogout').addEventListener('click', () => { closeMenu(); signOutCloud(); });
  $('mColors').addEventListener('click', () => { closeMenu(); openColors(); });
  $('mExport').addEventListener('click', async () => {
    closeMenu();
    toast('Preparando copia…');
    const tasks = []; let missing = 0;
    for (const t of state.tasks) {
      const images = [];
      for (const im of t.images) {
        const b = await imageBlob(im);
        if (b) images.push({ id: im.id, name: im.name, dataUrl: await blobToDataURL(b) }); else missing++;
      }
      tasks.push(Object.assign({}, t, { images }));
    }
    const data = { app: 'tablero-tareas', version: 4, savedAt: nowISO(), colors: state.colors, tasks };
    downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'tareas-copia-' + todayISO() + '.json');
    toast(missing ? 'Copia descargada (' + missing + ' imágenes no disponibles)' : 'Copia descargada');
  });
  $('mImport').addEventListener('click', () => { closeMenu(); $('importInput').value = ''; $('importInput').click(); });
  $('importInput').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    let raw;
    try { raw = JSON.parse(await f.text()); } catch (err) { toast('Ese archivo no es una copia de tareas válida'); return; }
    const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.tasks) ? raw.tasks : null);
    if (!arr) { toast('Ese archivo no es una copia de tareas válida'); return; }
    const items = arr.filter((t) => t && typeof t === 'object' && !t.deletedAt);
    const ok = await confirmBox('Importar tareas', 'Se añadirán ' + items.length + ' tareas de «' + f.name + '». Si alguna ya existe aquí, se sustituirá por la del archivo.', 'Importar');
    if (!ok) return;
    const now = nowISO();
    for (const src of items) {
      const images = [];
      for (const im of (Array.isArray(src.images) ? src.images : [])) {
        if (im && typeof im.dataUrl === 'string' && /^data:image\//.test(im.dataUrl)) {
          try {
            const blob = await dataURLToBlob(im.dataUrl); const nid = newId();
            await imgPut(nid, blob);
            const meta_ = { id: nid, name: str(im.name, 200) || 'imagen', mime: blob.type || 'image/jpeg' };
            if (mode === 'cloud' && !DEMO) await putImageDoc(meta_, blob, true);
            images.push(meta_);
          } catch (err) {}
        }
      }
      const t = cleanTask(Object.assign({}, src, { images: [], updatedAt: now }));
      t.images = images;
      const existing = state.tasks.find((x) => x.id === t.id);
      if (existing) opUpdate(t.id, Object.assign({}, t)); else opCreate(t);
    }
    const cols = cleanColors(raw && raw.colors);
    if (Object.keys(cols).length && !Object.keys(state.colors).length) opColors(cols);
    toast(items.length + ' tareas importadas');
  });

  // install prompt
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('mInstall').hidden = false; });
  window.addEventListener('appinstalled', () => { $('mInstall').hidden = true; deferredInstall = null; toast('App instalada'); });
  $('mInstall').addEventListener('click', async () => { closeMenu(); if (!deferredInstall) return; deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) {} deferredInstall = null; $('mInstall').hidden = true; });

  // ================= filters & shortcuts =================
  try { const r = localStorage.getItem('tablero.recent'); if (r !== null) filters.recent = r === '1'; const l = localStorage.getItem('tablero.lane'); if (STATUSES.some((s) => s.id === l)) activeLane = l; } catch (e) {}
  $('fRecent').checked = filters.recent;
  $('filtersBtn').addEventListener('click', () => {
    const on = document.body.classList.toggle('show-filters');
    $('filtersBtn').setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) setTimeout(() => $('q').focus({ preventScroll: true }), 50);
    requestAnimationFrame(updateIndicator);
  });
  $('q').addEventListener('input', (e) => { filters.q = e.target.value.trim(); render(); });
  $('fPrio').addEventListener('change', (e) => { filters.prio = e.target.value; render(); });
  $('fTag').addEventListener('change', (e) => { filters.tag = e.target.value; render(); });
  $('fRecent').addEventListener('change', (e) => { filters.recent = e.target.checked; try { localStorage.setItem('tablero.recent', filters.recent ? '1' : '0'); } catch (err) {} render(); });
  const anyDialogOpen = () => [...document.querySelectorAll('dialog')].some((d) => d.open);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !anyDialogOpen() && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); openEditor(null); }
  });
  if (bc) bc.onmessage = async () => {
    if (mode !== 'local') return;
    try { const s = await store('kv', 'get', 'state'); state = cleanLocalState(s); } catch (e) {}
    if (!dragId && !anyDialogOpen()) render();
  };
  window.addEventListener('online', updateSyncStatus);
  window.addEventListener('offline', updateSyncStatus);

  // ================= start =================
  function demoState() {
    const t = todayISO(), now = nowISO();
    const mk = (title, status, priority, due, tag, color, notes, order, extra) => Object.assign({ id: newId(), title, notes: notes || '', status, priority, due, tag, color, images: [], order, createdAt: now, updatedAt: now, doneAt: status === 'hecho' ? addDays(t, -order - 1) : '' }, extra || {});
    return {
      colors: { rojo: 'Cliente', azul: 'Interno', verde: 'Personal' },
      tasks: [
        mk('Revisar propuesta de renovación de pólizas', 'pendiente', 'alta', addDays(t, 1), 'Renovaciones', 'rojo', 'Comparar condiciones con la oferta del año pasado.', 0),
        mk('Preparar informe trimestral de incidencias', 'pendiente', 'media', addDays(t, 5), 'Informes', 'azul', '', 1),
        mk('Actualizar inventario de portátiles', 'pendiente', 'baja', '', 'Sistemas', '', '', 2),
        mk('Migrar buzones compartidos a Exchange Online', 'curso', 'alta', addDays(t, -2), 'Sistemas', 'azul', 'Quedan 3 buzones del área comercial.', 0, { images: [{ id: 'demo-img', name: 'captura.png', mime: 'image/png' }] }),
        mk('Llamar a proveedor por la factura de noviembre', 'curso', 'media', t, 'Proveedores', 'rojo', '', 1),
        mk('Renovar certificado SSL de la intranet', 'hecho', 'alta', '', 'Sistemas', 'azul', '', 0),
        mk('Reservar vacaciones de Navidad', 'hecho', 'baja', '', 'Personal', 'verde', '', 1),
      ],
    };
  }
  async function start() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    if (DEMO) {
      state = demoState(); render(); updateSyncStatus();
      banner('Esto es una demo con tareas de ejemplo: los cambios no se guardan.');
      return;
    }
    try { const m = await store('kv', 'get', 'meta'); if (m) meta = Object.assign(meta, { email: m.email || '', cloudUid: m.cloudUid || '', migratedUid: m.migratedUid || '' }); } catch (e) {}
    let local = { tasks: [], colors: {} };
    try { local = cleanLocalState(await store('kv', 'get', 'state')); } catch (e) {}
    localTasks = local.tasks; localColors = local.colors;
    if (meta.cloudUid) { mode = 'cloud'; cloudLoaded = false; } // signed in before: wait for the cloud
    else { state = { tasks: localTasks.slice(), colors: Object.assign({}, localColors) }; }
    render(); updateSyncStatus();
    try {
      const { auth, A } = await loadFirebase();
      A.getRedirectResult(auth).catch((e) => { console.warn('redirect', e); if (e && e.code) toast('No se pudo completar el inicio de sesión (' + e.code + ')'); });
      A.onAuthStateChanged(auth, async (u) => {
        if (u) { await startCloud(u); }
        else {
          stopCloud(); mode = 'local'; user = null;
          let l = { tasks: [], colors: {} };
          try { l = cleanLocalState(await store('kv', 'get', 'state')); } catch (e) {}
          localTasks = l.tasks; localColors = l.colors;
          state = { tasks: localTasks.slice(), colors: Object.assign({}, localColors) };
          render(); updateSyncStatus();
          banner('Inicia sesión con Google para tener tus tareas sincronizadas en tiempo real entre el PC y el móvil.', 'Iniciar sesión con Google', signIn);
        }
      });
    } catch (e) {
      // No connection and the sign-in library is not cached yet: keep working on this device
      if (mode === 'cloud') { mode = 'local'; state = { tasks: localTasks.slice(), colors: Object.assign({}, localColors) }; render(); }
      updateSyncStatus();
      banner('Sin conexión: no se ha podido cargar la sincronización. Vuelve a abrir la app cuando tengas red.');
    }
  }
  start();
})();
