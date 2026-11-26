// Strumenti che lavorano sulle pagine: organizza, ruota, elimina, estrai, unisci, dividi, dividi a metà, ritaglia.
import { h, toast, busy, PDFDocument, degrees, loadPdfJs, renderPage, parseRanges, parseGroups, openPdf, baseName, mm } from './core.js';

/* ---------- miniature con rendering "pigro" ---------- */
const queue = []; let running = 0;
function lazyThumb(pdf, n, width = 150) {
  const box = h('div', { class: 'thumb-img' });
  const io = new IntersectionObserver(es => {
    if (!es.some(e => e.isIntersecting)) return;
    io.disconnect();
    queue.push(async () => { try { box.append(await renderPage(pdf, n, width)); } catch (e) { console.warn(e); } });
    pump();
  }, { rootMargin: '300px' });
  io.observe(box);
  return box;
}
function pump() {
  while (running < 3 && queue.length) { running++; queue.shift()().finally(() => { running--; pump(); }); }
}

// Mappa un rettangolo in frazioni della pagina VISUALIZZATA (origine in alto a sinistra) nelle coordinate PDF.
export function displayFracToPdf(box, rot, f) {
  const map = (fx, fy) => {
    switch (((rot % 360) + 360) % 360) {
      case 90: return [box.x + fy * box.width, box.y + fx * box.height];
      case 180: return [box.x + (1 - fx) * box.width, box.y + fy * box.height];
      case 270: return [box.x + (1 - fy) * box.width, box.y + (1 - fx) * box.height];
      default: return [box.x + fx * box.width, box.y + (1 - fy) * box.height];
    }
  };
  const [ax, ay] = map(f.x0, f.y0), [bx, by] = map(f.x1, f.y1);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
}

// Costruisce un nuovo PDF da una lista di pagine {doc, n (0-based) | null = bianca, rot}
async function buildDoc(pages, docs) {
  const out = await PDFDocument.create();
  const loaded = new Map();
  for (const p of pages) {
    if (p.n == null) { out.addPage(p.size || [595.28, 841.89]); continue; }
    if (!loaded.has(p.doc)) loaded.set(p.doc, await PDFDocument.load(docs[p.doc].bytes, { updateMetadata: false }));
    const [cp] = await out.copyPages(loaded.get(p.doc), [p.n]);
    if (p.rot) cp.setRotation(degrees((cp.getRotation().angle + p.rot + 360) % 360));
    out.addPage(cp);
  }
  return out.save();
}

/* ---------- Griglia di pagine (organizza / ruota / elimina / estrai) ---------- */
async function pageGrid(work, files, api, mode) {
  const docs = [];
  const pages = [];
  const addDoc = async f => {
    const pdf = await loadPdfJs(f.bytes);
    const di = docs.push({ ...f, pdf }) - 1;
    for (let i = 0; i < pdf.numPages; i++) pages.push({ doc: di, n: i, rot: 0, sel: false, key: Math.random() });
  };
  busy('Preparo le miniature…');
  for (const f of files) await addDoc(f);
  busy();

  const grid = h('div', { class: 'thumbs' });
  const info = h('span', { class: 'muted' });
  const rangeInp = h('input', { class: 'inp', placeholder: 'es. 1-3, 7, 10-', 'aria-label': 'Pagine' });
  let dragFrom = null;

  const sync = () => {
    const sel = pages.filter(p => p.sel).length;
    info.textContent = mode === 'elimina' ? `${sel} pagine da eliminare su ${pages.length}` : mode === 'estrai' ? `${sel} pagine selezionate su ${pages.length}` : `${pages.length} pagine`;
  };
  const draw = () => {
    grid.replaceChildren(...pages.map((p, i) => {
      const d = docs[p.doc];
      const img = p.n == null ? h('div', { class: 'thumb-img blank', text: 'Pagina bianca' }) : (p._img ||= lazyThumb(d.pdf, p.n + 1));
      img.style.transform = `rotate(${p.rot}deg)`;
      const card = h('figure', { class: 'th' + (p.sel ? ' sel' : '') + (mode === 'elimina' && p.sel ? ' del' : ''), draggable: mode === 'organizza' ? 'true' : null, tabindex: '0', 'aria-label': 'Pagina ' + (i + 1) },
        h('div', { class: 'thumb-box' }, img), h('figcaption', { text: String(i + 1) + (docs.length > 1 && p.n != null ? ' · ' + baseName(d.name).slice(0, 14) : '') }));
      const act = () => {
        if (mode === 'ruota') p.rot = (p.rot + 90) % 360;
        else if (mode === 'elimina' || mode === 'estrai') p.sel = !p.sel;
        else return;
        draw(); sync();
      };
      if (mode !== 'organizza') { card.addEventListener('click', act); card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } }); }
      if (mode === 'organizza') {
        const btn = (lbl, title, fn) => h('button', { class: 'mini', title, 'aria-label': title, onclick: e => { e.stopPropagation(); fn(); draw(); sync(); }, text: lbl });
        card.append(h('div', { class: 'th-tools' },
          btn('←', 'Sposta a sinistra', () => i > 0 && pages.splice(i - 1, 0, pages.splice(i, 1)[0])),
          btn('⟲', 'Ruota a sinistra', () => p.rot = (p.rot + 270) % 360),
          btn('⟳', 'Ruota a destra', () => p.rot = (p.rot + 90) % 360),
          btn('⧉', 'Duplica', () => pages.splice(i + 1, 0, { ...p, key: Math.random(), _img: null })),
          btn('+', 'Inserisci pagina bianca dopo', () => pages.splice(i + 1, 0, { doc: p.doc, n: null, rot: 0, key: Math.random(), size: d.pdf && p.n != null ? null : null })),
          btn('✕', 'Elimina', () => pages.splice(i, 1)),
          btn('→', 'Sposta a destra', () => i < pages.length - 1 && pages.splice(i + 1, 0, pages.splice(i, 1)[0]))));
        card.addEventListener('dragstart', e => { dragFrom = i; e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
        card.addEventListener('dragend', () => card.classList.remove('dragging'));
        card.addEventListener('dragover', e => { e.preventDefault(); card.classList.add('dropto'); });
        card.addEventListener('dragleave', () => card.classList.remove('dropto'));
        card.addEventListener('drop', e => { e.preventDefault(); if (dragFrom == null || dragFrom === i) return; pages.splice(i, 0, pages.splice(dragFrom, 1)[0]); dragFrom = null; draw(); });
      }
      return card;
    }));
  };

  const applyRange = () => {
    try { const s = new Set(parseRanges(rangeInp.value, pages.length)); pages.forEach((p, i) => p.sel = s.has(i + 1)); draw(); sync(); }
    catch (e) { toast(e.message, 'err'); }
  };
  rangeInp.addEventListener('keydown', e => e.key === 'Enter' && applyRange());

  const addInp = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true, onchange: async () => {
    try { for (const f of addInp.files) await addDoc(await openPdf(f)); draw(); sync(); } catch (e) { toast(e.message, 'err'); }
    addInp.value = '';
  } });

  const go = async () => {
    let list = pages;
    if (mode === 'elimina') list = pages.filter(p => !p.sel);
    if (mode === 'estrai') list = pages.filter(p => p.sel);
    if (!list.length) return toast(mode === 'estrai' ? 'Seleziona almeno una pagina.' : 'Il documento non può restare senza pagine.', 'err');
    busy('Creo il PDF…');
    try {
      const sized = await Promise.all(list.map(async p => p.n == null && !p.size ? { ...p, size: await sizeOfNeighbour(p) } : p));
      const bytes = await buildDoc(sized, docs);
      busy();
      const suffix = { organizza: 'organizzato', ruota: 'ruotato', elimina: 'pagine-eliminate', estrai: 'estratto' }[mode];
      api.result([{ name: `${baseName(docs[0].name)}-${suffix}.pdf`, data: bytes }]);
    } catch (e) { busy(); toast('Errore: ' + e.message, 'err'); console.error(e); }
  };
  const sizeOfNeighbour = async p => {
    const ref = pages.find(q => q.n != null);
    if (!ref) return [595.28, 841.89];
    const pg = await docs[ref.doc].pdf.getPage(ref.n + 1);
    const [x0, y0, x1, y1] = pg.view; return [x1 - x0, y1 - y0];
  };

  const tools = {
    organizza: [h('button', { class: 'btn', onclick: () => addInp.click(), text: '+ Aggiungi PDF' }), addInp,
      h('button', { class: 'btn', onclick: () => { pages.reverse(); draw(); }, text: 'Inverti ordine' }),
      h('span', { class: 'muted', text: 'Trascina le miniature per riordinarle.' })],
    ruota: [h('button', { class: 'btn', onclick: () => { pages.forEach(p => p.rot = (p.rot + 270) % 360); draw(); }, text: '⟲ Ruota tutte a sinistra' }),
      h('button', { class: 'btn', onclick: () => { pages.forEach(p => p.rot = (p.rot + 90) % 360); draw(); }, text: '⟳ Ruota tutte a destra' }),
      h('span', { class: 'muted', text: 'Oppure clicca una pagina per ruotarla di 90°.' })],
    elimina: [h('label', { class: 'field inline' }, h('span', { text: 'Pagine da eliminare' }), rangeInp), h('button', { class: 'btn', onclick: applyRange, text: 'Seleziona' }), h('span', { class: 'muted', text: 'oppure clicca le pagine.' })],
    estrai: [h('label', { class: 'field inline' }, h('span', { text: 'Pagine da estrarre' }), rangeInp), h('button', { class: 'btn', onclick: applyRange, text: 'Seleziona' }),
      h('button', { class: 'btn', onclick: () => { const all = pages.every(p => p.sel); pages.forEach(p => p.sel = !all); draw(); sync(); }, text: 'Tutte / nessuna' })],
  }[mode];

  work.append(
    h('div', { class: 'bar' }, ...tools),
    grid,
    h('div', { class: 'actionbar' }, info, h('button', { class: 'btn primary big', onclick: go, text: { organizza: 'Salva il PDF', ruota: 'Applica rotazione', elimina: 'Elimina le pagine', estrai: 'Estrai le pagine' }[mode] })));
  draw(); sync();
}

/* ---------- Unisci ---------- */
async function merge(work, files, api) {
  const list = [];
  const add = async f => { const pdf = await loadPdfJs(f.bytes); list.push({ ...f, pdf, range: '' }); };
  busy('Leggo i file…'); for (const f of files) await add(f); busy();
  const ul = h('ol', { class: 'filelist' });
  let dragFrom = null;
  const draw = () => ul.replaceChildren(...list.map((f, i) => {
    const range = h('input', { class: 'inp small', value: f.range, placeholder: 'tutte', 'aria-label': 'Pagine da includere di ' + f.name, oninput: e => f.range = e.target.value });
    const li = h('li', { draggable: 'true' },
      h('div', { class: 'fl-thumb' }, (f._t ||= lazyThumb(f.pdf, 1, 70))),
      h('div', { class: 'fl-main' }, h('b', { text: f.name }), h('small', { text: f.pdf.numPages + (f.pdf.numPages === 1 ? ' pagina' : ' pagine') })),
      h('label', { class: 'field inline' }, h('span', { text: 'Pagine' }), range),
      h('div', { class: 'fl-btns' },
        h('button', { class: 'mini', title: 'Su', 'aria-label': 'Sposta su', onclick: () => { if (i) { list.splice(i - 1, 0, list.splice(i, 1)[0]); draw(); } }, text: '↑' }),
        h('button', { class: 'mini', title: 'Giù', 'aria-label': 'Sposta giù', onclick: () => { if (i < list.length - 1) { list.splice(i + 1, 0, list.splice(i, 1)[0]); draw(); } }, text: '↓' }),
        h('button', { class: 'mini', title: 'Togli', 'aria-label': 'Togli dalla lista', onclick: () => { list.splice(i, 1); draw(); }, text: '✕' })));
    li.addEventListener('dragstart', () => dragFrom = i);
    li.addEventListener('dragover', e => e.preventDefault());
    li.addEventListener('drop', e => { e.preventDefault(); if (dragFrom != null && dragFrom !== i) { list.splice(i, 0, list.splice(dragFrom, 1)[0]); draw(); } dragFrom = null; });
    return li;
  }));
  const addInp = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true, onchange: async () => {
    try { for (const f of addInp.files) await add(await openPdf(f)); draw(); } catch (e) { toast(e.message, 'err'); } addInp.value = '';
  } });
  const sortBtn = h('button', { class: 'btn', onclick: () => { list.sort((a, b) => a.name.localeCompare(b.name, 'it', { numeric: true })); draw(); }, text: 'Ordina per nome' });
  const go = async () => {
    if (list.length < 2) return toast('Servono almeno due file da unire.', 'err');
    busy('Unisco i file…');
    try {
      const out = await PDFDocument.create();
      for (const f of list) {
        const src = await PDFDocument.load(f.bytes, { updateMetadata: false });
        const idx = f.range.trim() ? parseRanges(f.range, src.getPageCount()).map(n => n - 1) : src.getPageIndices();
        (await out.copyPages(src, idx)).forEach(p => out.addPage(p));
      }
      const bytes = await out.save(); busy();
      api.result([{ name: 'uniti.pdf', data: bytes }]);
    } catch (e) { busy(); toast(e.message, 'err'); }
  };
  work.append(h('div', { class: 'bar' }, h('button', { class: 'btn', onclick: () => addInp.click(), text: '+ Aggiungi file' }), addInp, sortBtn, h('span', { class: 'muted', text: 'Trascina i file per cambiare l’ordine.' })),
    ul, h('div', { class: 'actionbar' }, h('span'), h('button', { class: 'btn primary big', onclick: go, text: 'Unisci i PDF' })));
  draw();
}

/* ---------- Dividi ---------- */
async function split(work, [f], api) {
  const src = await PDFDocument.load(f.bytes, { updateMetadata: false });
  const N = src.getPageCount();
  const mode = h('select', { class: 'inp', 'aria-label': 'Modo di divisione' },
    h('option', { value: 'ogni', text: 'Ogni N pagine' }), h('option', { value: 'singole', text: 'Una pagina per file' }),
    h('option', { value: 'dopo', text: 'Dopo le pagine indicate' }), h('option', { value: 'intervalli', text: 'Intervalli personalizzati' }),
    h('option', { value: 'pari', text: 'Pagine pari e dispari in due file' }));
  const val = h('input', { class: 'inp', value: '2', 'aria-label': 'Valore' });
  const lbl = h('span', { text: 'Numero di pagine per file' });
  const hint = h('p', { class: 'muted' });
  const upd = () => {
    const m = mode.value;
    val.parentElement.hidden = m === 'singole' || m === 'pari';
    lbl.textContent = { ogni: 'Numero di pagine per file', dopo: 'Dividi dopo le pagine (es. 3, 7)', intervalli: 'Intervalli (es. 1-3, 4-10, 11-)' }[m] || '';
    val.placeholder = { ogni: '2', dopo: '3, 7', intervalli: '1-3, 4-10' }[m] || '';
    hint.textContent = `Il documento ha ${N} pagine.`;
  };
  mode.addEventListener('change', () => { val.value = ''; upd(); });
  const go = async () => {
    let groups;
    try {
      const m = mode.value;
      if (m === 'singole') groups = [...Array(N)].map((_, i) => [i + 1]);
      else if (m === 'ogni') { const k = parseInt(val.value); if (!(k > 0)) throw new Error('Indica un numero di pagine valido.'); groups = []; for (let i = 1; i <= N; i += k) groups.push([...Array(Math.min(k, N - i + 1))].map((_, j) => i + j)); }
      else if (m === 'dopo') { const cuts = [...new Set(parseRanges(val.value, N))].sort((a, b) => a - b).filter(c => c < N); groups = []; let s = 1; for (const c of [...cuts, N]) { groups.push([...Array(c - s + 1)].map((_, j) => s + j)); s = c + 1; } }
      else if (m === 'pari') groups = [[...Array(N)].map((_, i) => i + 1).filter(i => i % 2), [...Array(N)].map((_, i) => i + 1).filter(i => !(i % 2))].filter(g => g.length);
      else groups = parseGroups(val.value, N);
      if (!groups.length) throw new Error('Nessuna pagina da dividere.');
    } catch (e) { return toast(e.message, 'err'); }
    busy('Divido il documento…');
    const outs = [];
    for (const [gi, g] of groups.entries()) {
      const out = await PDFDocument.create();
      (await out.copyPages(src, g.map(n => n - 1))).forEach(p => out.addPage(p));
      const tag = mode.value === 'pari' ? (gi ? 'pari' : 'dispari') : g.length === 1 ? 'p' + g[0] : `p${g[0]}-${g[g.length - 1]}`;
      outs.push({ name: `${baseName(f.name)}-${tag}.pdf`, data: await out.save() });
    }
    busy(); api.result(outs);
  };
  work.append(h('div', { class: 'panel' },
    h('label', { class: 'field' }, h('span', { text: 'Come vuoi dividere?' }), mode),
    h('label', { class: 'field' }, lbl, val), hint,
    h('button', { class: 'btn primary big', onclick: go, text: 'Dividi il PDF' })));
  upd();
}

/* ---------- Dividi a metà ---------- */
async function splitHalf(work, [f], api) {
  const dir = h('select', { class: 'inp', 'aria-label': 'Direzione' }, h('option', { value: 'v', text: 'Verticale (sinistra | destra)' }), h('option', { value: 'o', text: 'Orizzontale (sopra / sotto)' }));
  const keep = h('input', { class: 'inp', placeholder: 'es. 1 (copertina)', 'aria-label': 'Pagine da non dividere' });
  const rtl = h('input', { type: 'checkbox' });
  const go = async () => {
    busy('Divido le pagine…');
    try {
      const src = await PDFDocument.load(f.bytes, { updateMetadata: false });
      const N = src.getPageCount();
      const skip = new Set(keep.value.trim() ? parseRanges(keep.value, N) : []);
      const out = await PDFDocument.create();
      for (let i = 0; i < N; i++) {
        if (skip.has(i + 1)) { out.addPage((await out.copyPages(src, [i]))[0]); continue; }
        let halves = dir.value === 'v' ? [{ x0: 0, y0: 0, x1: .5, y1: 1 }, { x0: .5, y0: 0, x1: 1, y1: 1 }] : [{ x0: 0, y0: 0, x1: 1, y1: .5 }, { x0: 0, y0: .5, x1: 1, y1: 1 }];
        if (rtl.checked) halves = halves.reverse();
        for (const fr of halves) {
          const [p] = await out.copyPages(src, [i]);
          const r = displayFracToPdf(p.getCropBox(), p.getRotation().angle, fr);
          p.setMediaBox(r.x, r.y, r.width, r.height); p.setCropBox(r.x, r.y, r.width, r.height);
          out.addPage(p);
        }
      }
      const bytes = await out.save(); busy();
      api.result([{ name: baseName(f.name) + '-diviso.pdf', data: bytes }]);
    } catch (e) { busy(); toast(e.message, 'err'); }
  };
  work.append(h('div', { class: 'panel' },
    h('label', { class: 'field' }, h('span', { text: 'Direzione del taglio' }), dir),
    h('label', { class: 'field' }, h('span', { text: 'Pagine da lasciare intere (facoltativo)' }), keep),
    h('label', { class: 'check' }, rtl, ' Ordine inverso (prima la metà destra / inferiore)'),
    h('button', { class: 'btn primary big', onclick: go, text: 'Dividi a metà' })));
}

/* ---------- Ritaglia ---------- */
async function crop(work, [f], api) {
  const pdf = await loadPdfJs(f.bytes);
  let pageNo = 1, sel = { x0: .05, y0: .05, x1: .95, y1: .95 };
  const stage = h('div', { class: 'crop-stage' });
  const rect = h('div', { class: 'crop-rect' }, ...['nw', 'ne', 'sw', 'se'].map(k => h('span', { class: 'hd ' + k, 'data-h': k })));
  const out = h('span', { class: 'muted' });
  const scope = h('select', { class: 'inp', 'aria-label': 'Applica a' }, h('option', { value: 'all', text: 'Tutte le pagine' }), h('option', { value: 'one', text: 'Solo la pagina mostrata' }));
  const pageSel = h('select', { class: 'inp', 'aria-label': 'Pagina' }, [...Array(pdf.numPages)].map((_, i) => h('option', { value: i + 1, text: 'Pagina ' + (i + 1) })));
  let pw = 0, ph = 0;
  const place = () => {
    Object.assign(rect.style, { left: sel.x0 * 100 + '%', top: sel.y0 * 100 + '%', width: (sel.x1 - sel.x0) * 100 + '%', height: (sel.y1 - sel.y0) * 100 + '%' });
    out.textContent = `Area: ${Math.round((sel.x1 - sel.x0) * pw / 72 * 25.4)} × ${Math.round((sel.y1 - sel.y0) * ph / 72 * 25.4)} mm`;
  };
  const show = async () => {
    const pg = await pdf.getPage(pageNo); const vp = pg.getViewport({ scale: 1 }); pw = vp.width; ph = vp.height;
    const c = await renderPage(pdf, pageNo, Math.min(560, work.clientWidth - 20));
    stage.replaceChildren(c, rect); place();
  };
  pageSel.addEventListener('change', () => { pageNo = +pageSel.value; show(); });
  // trascinamento: nuovo rettangolo, spostamento o maniglie
  stage.addEventListener('pointerdown', e => {
    const b = stage.getBoundingClientRect();
    const fx = x => Math.min(1, Math.max(0, (x - b.left) / b.width)), fy = y => Math.min(1, Math.max(0, (y - b.top) / b.height));
    const hd = e.target.dataset.h, start = { ...sel }, sx = fx(e.clientX), sy = fy(e.clientY);
    const inside = e.target === rect;
    stage.setPointerCapture(e.pointerId);
    const move = ev => {
      const x = fx(ev.clientX), y = fy(ev.clientY);
      if (hd) { if (hd.includes('w')) sel.x0 = Math.min(x, sel.x1 - .02); if (hd.includes('e')) sel.x1 = Math.max(x, sel.x0 + .02); if (hd.includes('n')) sel.y0 = Math.min(y, sel.y1 - .02); if (hd.includes('s')) sel.y1 = Math.max(y, sel.y0 + .02); }
      else if (inside) { const dx = Math.max(-start.x0, Math.min(1 - start.x1, x - sx)), dy = Math.max(-start.y0, Math.min(1 - start.y1, y - sy)); sel = { x0: start.x0 + dx, x1: start.x1 + dx, y0: start.y0 + dy, y1: start.y1 + dy }; }
      else sel = { x0: Math.min(sx, x), y0: Math.min(sy, y), x1: Math.max(sx, x, Math.min(sx, x) + .02), y1: Math.max(sy, y, Math.min(sy, y) + .02) };
      place();
    };
    const up = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); };
    stage.addEventListener('pointermove', move); stage.addEventListener('pointerup', up);
  });
  const go = async () => {
    busy('Ritaglio…');
    try {
      const doc = await PDFDocument.load(f.bytes, { updateMetadata: false });
      doc.getPages().forEach((p, i) => {
        if (scope.value === 'one' && i !== pageNo - 1) return;
        const r = displayFracToPdf(p.getCropBox(), p.getRotation().angle, sel);
        p.setMediaBox(r.x, r.y, r.width, r.height); p.setCropBox(r.x, r.y, r.width, r.height);
      });
      const bytes = await doc.save(); busy();
      api.result([{ name: baseName(f.name) + '-ritagliato.pdf', data: bytes }]);
    } catch (e) { busy(); toast(e.message, 'err'); }
  };
  work.append(h('div', { class: 'split' },
    h('div', {}, h('div', { class: 'bar' }, pageSel, h('span', { class: 'muted', text: 'Disegna o sposta il riquadro da tenere.' })), stage),
    h('div', { class: 'panel' }, h('label', { class: 'field' }, h('span', { text: 'Applica a' }), scope), out,
      h('button', { class: 'btn', onclick: () => { sel = { x0: 0, y0: 0, x1: 1, y1: 1 }; place(); }, text: 'Tutta la pagina' }),
      h('button', { class: 'btn primary big', onclick: go, text: 'Ritaglia il PDF' }))));
  await show();
}

export const pageTools = [
  { id: 'organizza', cat: 'Pagine', icon: 'grid', title: 'Organizza pagine', desc: 'Riordina, ruota, duplica, elimina e inserisci pagine.', keys: 'ordina sposta riordina', input: 'pdf', mount: (w, f, a) => pageGrid(w, f, a, 'organizza') },
  { id: 'unisci', cat: 'Pagine', icon: 'merge', title: 'Unisci PDF', desc: 'Combina più PDF in un unico file, nell’ordine che vuoi.', keys: 'combina merge', input: 'pdfs', mount: merge },
  { id: 'dividi', cat: 'Pagine', icon: 'split', title: 'Dividi PDF', desc: 'Separa un PDF in più file per pagine o intervalli.', keys: 'separa split', input: 'pdf', mount: split },
  { id: 'estrai', cat: 'Pagine', icon: 'extract', title: 'Estrai pagine', desc: 'Crea un nuovo PDF con solo le pagine scelte.', input: 'pdf', mount: (w, f, a) => pageGrid(w, f, a, 'estrai') },
  { id: 'elimina', cat: 'Pagine', icon: 'trash', title: 'Elimina pagine', desc: 'Togli le pagine che non servono.', keys: 'cancella rimuovi', input: 'pdf', mount: (w, f, a) => pageGrid(w, f, a, 'elimina') },
  { id: 'ruota', cat: 'Pagine', icon: 'rotate', title: 'Ruota pagine', desc: 'Ruota tutte le pagine o solo alcune.', input: 'pdf', mount: (w, f, a) => pageGrid(w, f, a, 'ruota') },
  { id: 'dividi-meta', cat: 'Pagine', icon: 'half', title: 'Dividi a metà', desc: 'Taglia ogni pagina in due: utile per scansioni di libri.', keys: 'scansione doppia pagina', input: 'pdf', mount: splitHalf },
  { id: 'ritaglia', cat: 'Pagine', icon: 'crop', title: 'Ritaglia', desc: 'Taglia i margini o tieni solo una parte della pagina.', keys: 'crop margini taglia', input: 'pdf', mount: crop },
];
