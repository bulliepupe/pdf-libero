// Editor PDF: testo, modifica del testo esistente, trova e sostituisci, whiteout, immagini, firma,
// forme, evidenziatore, disegno a mano libera, link, note, timbri. Annulla/ripeti.
import { listAssets, saveAsset, touchAsset, deleteAsset } from './store.js';
import { h, toast, busy, modal, PDFLib, PDFDocument, StandardFonts, PDFName, PDFString, degrees, loadPdfJs, pdfjsLib, baseName, hexToRgb, safeText, fontFor, today } from './core.js';

const CSS_FONT = { Helvetica: 'Arial, Helvetica, sans-serif', Times: '"Times New Roman", Times, serif', Courier: '"Courier New", Courier, monospace' };
const BASE = { Helvetica: .945, Times: .937, Courier: .866 }; // distanza della linea di base dall'alto, in "size"
const LH = 1.2;
const TOOLS = [
  ['select', 'Seleziona', 'M5 3l14 8-6 2-2 6z'], ['text', 'Testo', 'M5 5h14M12 5v14M9 19h6'], ['edittext', 'Testo esistente', 'M4 18h8M8 6v12M15 7l4 4-7 7h-4v-4z'],
  ['whiteout', 'Bianchetto', 'M4 7h16v10H4z'], ['image', 'Immagine', 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6'], ['sign', 'Firma', 'M3 17c3-6 5-6 6-3s2 3 4-1 3-3 4 0M3 21h18'],
  ['highlight', 'Evidenzia', 'M4 20h8M6 16l8-12 5 3-8 12H6z'], ['pen', 'Disegna', 'M3 21c4-1 6-4 9-8l6-6-3-3-6 6c-4 3-6 6-6 11z'],
  ['rect', 'Rettangolo', 'M4 6h16v12H4z'], ['ellipse', 'Ellisse', 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7z'], ['line', 'Linea', 'M4 20L20 4'], ['arrow', 'Freccia', 'M4 20L20 4M11 4h9v9'],
  ['link', 'Link', 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1'], ['note', 'Nota', 'M4 4h16v12h-6l-4 4v-4H4z'], ['stamp', 'Timbro', 'M8 3h8v7l3 3v3H5v-3l3-3zM4 20h16'],
];
const svgIcon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`; return s; };

async function editor(work, [f], api, startTool) {
  const pdf = await loadPdfJs(f.bytes);
  const pages = []; // {n, vp1, wrap, canvasBox, ov, rendered, textItems}
  let objs = [], undo = [], redo = [], selId = null, tool = 'select', Z = 1, editing = null, pending = null;
  const images = {}; // key -> {url, bytes, png}
  const D = { color: '#111111', stroke: '#d22d2d', fill: '', fillOn: false, sw: 2, size: 14, font: 'Helvetica', bold: false, italic: false, hl: '#ffe14d', pen: '#1f4fd8' };
  const uid = () => Math.random().toString(36).slice(2, 9);
  const byId = id => objs.find(o => o.id === id);
  const snap = () => { undo.push(JSON.stringify(objs)); if (undo.length > 200) undo.shift(); redo = []; };

  /* ---------- interfaccia ---------- */
  const toolBtns = {};
  const toolbar = h('div', { class: 'ed-tools', role: 'toolbar', 'aria-label': 'Strumenti di modifica' }, TOOLS.map(([id, label, d]) =>
    toolBtns[id] = h('button', { class: 'tbtn', 'aria-pressed': 'false', title: label, onclick: () => setTool(id) }, svgIcon(d), h('span', { text: label }))));
  const props = h('div', { class: 'ed-props' });
  const pageInfo = h('span', { class: 'muted' });
  const zoomTxt = h('span', { class: 'zoomtxt' });
  const findBtn = h('button', { class: 'btn small', onclick: () => findReplace(), text: 'Trova e sostituisci' });
  const top = h('div', { class: 'ed-top' },
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn small', title: 'Annulla (Ctrl+Z)', onclick: () => doUndo(), text: '↶ Annulla' }),
      h('button', { class: 'btn small', title: 'Ripeti (Ctrl+Y)', onclick: () => doRedo(), text: '↷ Ripeti' }),
      findBtn,
      h('span', { class: 'sep' }),
      h('button', { class: 'btn small', 'aria-label': 'Riduci zoom', onclick: () => setZoom(Z / 1.2), text: '−' }), zoomTxt,
      h('button', { class: 'btn small', 'aria-label': 'Aumenta zoom', onclick: () => setZoom(Z * 1.2), text: '+' }),
      h('button', { class: 'btn small', onclick: () => fitWidth(), text: 'Adatta' }), pageInfo),
    h('button', { class: 'btn primary', onclick: () => apply(), text: 'Applica le modifiche' }));
  const scroller = h('div', { class: 'ed-pages' });
  const fileImg = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { const fl = fileImg.files[0]; if (!fl) return; busy('Carico l’immagine…'); try { const key = await addImage(fl, true); busy(); pending = { type: 'image', key }; hint('Clicca sulla pagina dove vuoi mettere l’immagine.'); } catch (e) { busy(); toast('Immagine non leggibile: ' + e.message, 'err'); } fileImg.value = ''; } });
  const hintEl = h('div', { class: 'ed-hint', role: 'status' });
  work.append(h('div', { class: 'editor' }, h('div', { class: 'ed-sticky' }, top, toolbar, props), hintEl, scroller, fileImg));
  const hint = t => { hintEl.textContent = t || ''; hintEl.hidden = !t; };

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const vp1 = page.getViewport({ scale: 1 });
    const canvasBox = h('div', { class: 'ed-canvas' });
    const ov = h('div', { class: 'ed-ov', 'data-page': n - 1 });
    const wrap = h('div', { class: 'ed-page' }, canvasBox, ov, h('span', { class: 'ed-pn', text: n }));
    const P = { n, page, vp1, wrap, canvasBox, ov, rendered: 0, textItems: null };
    pages.push(P);
    scroller.append(wrap);
    ov.addEventListener('pointerdown', e => onDown(e, P));
    ov.addEventListener('dblclick', e => { const el = e.target.closest('.obj'); const o = el && byId(el.dataset.id); if (o?.type === 'text') startEdit(o); });
  }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { const P = pages.find(p => p.wrap === e.target); renderCanvas(P); } }), { root: null, rootMargin: '600px' });
  pages.forEach(P => io.observe(P.wrap));
  const onScroll = () => { const mid = window.innerHeight / 2; const P = pages.find(p => { const r = p.wrap.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; }); if (P) pageInfo.textContent = `Pagina ${P.n} di ${pages.length}`; };
  window.addEventListener('scroll', onScroll, { passive: true });

  async function renderCanvas(P) {
    if (P.rendered === Z) return;
    P.rendered = Z;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = P.page.getViewport({ scale: Z * dpr });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await P.page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    if (P.rendered === Z) P.canvasBox.replaceChildren(c);
  }
  function layout() {
    for (const P of pages) {
      const W = P.vp1.width * Z, H = P.vp1.height * Z;
      Object.assign(P.wrap.style, { width: W + 'px', height: H + 'px' });
      if (P.rendered && P.rendered !== Z) { P.rendered = 0; const r = P.wrap.getBoundingClientRect(); if (r.bottom > -600 && r.top < innerHeight + 600) renderCanvas(P); }
    }
    zoomTxt.textContent = Math.round(Z * 100) + '%';
    drawAll();
  }
  const setZoom = z => { Z = Math.max(.3, Math.min(4, z)); layout(); };
  const fitWidth = () => setZoom(Math.min(2, (scroller.clientWidth - 24) / Math.max(...pages.map(p => p.vp1.width))));

  /* ---------- oggetti nel DOM ---------- */
  function bbox(o) {
    if (o.type === 'line' || o.type === 'arrow') { const p = 6 + o.sw * 2; return { x: Math.min(o.x1, o.x2) - p, y: Math.min(o.y1, o.y2) - p, w: Math.abs(o.x2 - o.x1) + 2 * p, h: Math.abs(o.y2 - o.y1) + 2 * p }; }
    if (o.type === 'pen') { const xs = o.pts.map(p => p[0]), ys = o.pts.map(p => p[1]); const p = 4 + o.sw; return { x: Math.min(...xs) - p, y: Math.min(...ys) - p, w: Math.max(...xs) - Math.min(...xs) + 2 * p, h: Math.max(...ys) - Math.min(...ys) + 2 * p }; }
    return { x: o.x, y: o.y, w: o.w, h: o.h };
  }
  function objEl(o) {
    const b = bbox(o);
    const el = h('div', { class: `obj o-${o.type}` + (o.id === selId ? ' sel' : ''), 'data-id': o.id, style: { left: b.x * Z + 'px', top: b.y * Z + 'px', width: b.w * Z + 'px', height: b.h * Z + 'px' } });
    const svg = inner => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('width', b.w * Z); s.setAttribute('height', b.h * Z); s.innerHTML = inner; return s; };
    const L = (x, y) => `${(x - b.x) * Z},${(y - b.y) * Z}`;
    switch (o.type) {
      case 'text':
        Object.assign(el.style, { width: 'auto', height: 'auto', font: `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : '400 '}${o.size * Z}px/${LH} ${CSS_FONT[o.font]}`, color: o.color });
        el.textContent = o.text; break;
      case 'whiteout': el.style.background = o.fill; break;
      case 'rect': case 'ellipse':
        Object.assign(el.style, { border: `${o.sw * Z}px solid ${o.stroke}`, background: o.fill || 'transparent', borderRadius: o.type === 'ellipse' ? '50%' : '0' }); break;
      case 'highlight': el.style.background = o.color; break;
      case 'line': case 'arrow': {
        const head = o.type === 'arrow' ? arrowHead(o).map(([x, y]) => L(x, y)) : null;
        el.append(svg(`<line x1="${(o.x1 - b.x) * Z}" y1="${(o.y1 - b.y) * Z}" x2="${(o.x2 - b.x) * Z}" y2="${(o.y2 - b.y) * Z}" stroke="transparent" stroke-width="${Math.max(14, o.sw * Z)}" class="hit"/>
          <line x1="${(o.x1 - b.x) * Z}" y1="${(o.y1 - b.y) * Z}" x2="${(o.x2 - b.x) * Z}" y2="${(o.y2 - b.y) * Z}" stroke="${o.stroke}" stroke-width="${o.sw * Z}" stroke-linecap="round"/>
          ${head ? `<polyline points="${head[0]} ${L(o.x2, o.y2)} ${head[1]}" fill="none" stroke="${o.stroke}" stroke-width="${o.sw * Z}" stroke-linecap="round" stroke-linejoin="round"/>` : ''}`)); break;
      }
      case 'pen': { const pts = o.pts.map(p => L(p[0], p[1])).join(' ');
        el.append(svg(`<polyline points="${pts}" fill="none" stroke="transparent" stroke-width="${Math.max(12, o.sw * Z)}" class="hit"/><polyline points="${pts}" fill="none" stroke="${o.stroke}" stroke-width="${o.sw * Z}" stroke-linecap="round" stroke-linejoin="round"/>`)); break; }
      case 'image': el.append(h('img', { src: images[o.key].url, alt: '', draggable: 'false' })); break;
      case 'link': el.append(h('span', { class: 'lk', text: o.dest ? '→ pagina ' + o.dest : o.url })); break;
      case 'note': el.title = o.text; el.append(svgIcon('M4 4h16v12h-6l-4 4v-4H4z')); break;
      case 'stamp':
        Object.assign(el.style, { color: o.color, borderColor: o.color, fontSize: o.size * Z + 'px', borderWidth: Math.max(1, o.size * .14 * Z) + 'px' });
        el.append(h('b', { text: o.text }), o.sub ? h('small', { text: o.sub, style: { fontSize: o.size * .45 * Z + 'px' } }) : null); break;
    }
    if (o.id === selId && !editing) {
      if (o.type === 'line' || o.type === 'arrow') { el.append(h('span', { class: 'hd p1', 'data-h': 'p1', style: { left: (o.x1 - b.x) * Z + 'px', top: (o.y1 - b.y) * Z + 'px' } }), h('span', { class: 'hd p2', 'data-h': 'p2', style: { left: (o.x2 - b.x) * Z + 'px', top: (o.y2 - b.y) * Z + 'px' } })); }
      else if (o.type !== 'pen' && o.type !== 'note') el.append(h('span', { class: 'hd se', 'data-h': 'se' }));
    }
    return el;
  }
  function drawAll() { pages.forEach((P, i) => drawPage(i)); drawProps(); }
  function drawPage(i) {
    const ov = pages[i].ov;
    const keep = editing && editing.page === i ? ov.querySelector(`[data-id="${editing.id}"]`) : null;
    ov.replaceChildren(...objs.filter(o => o.page === i).map(o => {
      if (keep && o.id === editing.id) return keep;
      const el = objEl(o);
      return el;
    }));
    // misura le caselle di testo
    for (const o of objs) if (o.page === i && (o.type === 'text' || o.type === 'stamp')) { const el = ov.querySelector(`[data-id="${o.id}"]`); if (el && el.offsetWidth) { o.w = el.offsetWidth / Z; o.h = el.offsetHeight / Z; } }
    if (tool === 'edittext') showTextBoxes(pages[i]);
  }
  const redraw = o => { if (o) drawPage(o.page); drawProps(); };

  /* ---------- strumenti ---------- */
  function setTool(t) {
    if (editing) endEdit();
    pending = null; tool = t;
    for (const [k, b] of Object.entries(toolBtns)) { b.classList.toggle('on', k === t); b.setAttribute('aria-pressed', String(k === t)); }
    scroller.dataset.tool = t;
    hint({ text: 'Clicca sulla pagina dove vuoi scrivere.', edittext: 'Clicca su un testo del PDF per modificarlo.', whiteout: 'Trascina per coprire una zona con un rettangolo bianco.', highlight: 'Trascina sopra il testo da evidenziare.', pen: 'Disegna tenendo premuto. Scegli Seleziona per smettere.', rect: 'Trascina per disegnare.', ellipse: 'Trascina per disegnare.', line: 'Trascina dal punto di partenza a quello di arrivo.', arrow: 'Trascina dalla coda alla punta.', link: 'Trascina un riquadro sulla zona da rendere cliccabile.', note: 'Clicca dove vuoi la nota.', stamp: 'Clicca dove vuoi il timbro.' }[t] || '');
    if (t === 'image') imageDialog();
    if (t === 'sign') signDialog();
    if (t === 'edittext') { pages.forEach(P => P.ov.classList.add('textmode')); ensureText(); } else pages.forEach(P => P.ov.classList.remove('textmode'));
    if (t !== 'select') select(null);
    drawProps();
  }
  function select(id) { if (editing && editing.id !== id) endEdit(); const prev = selId; selId = id; const a = byId(prev), b = byId(id); if (a) drawPage(a.page); if (b && b !== a) drawPage(b.page); drawProps(); }

  const pt = (e, P) => { const r = P.ov.getBoundingClientRect(); return [(e.clientX - r.left) / Z, (e.clientY - r.top) / Z]; };

  async function onDown(e, P) {
    if (editing && e.target.closest('.obj')?.dataset.id === editing.id) return;
    if (editing) endEdit();
    const pi = P.n - 1, [x, y] = pt(e, P);
    if (pending) { e.preventDefault(); placePending(pi, x, y); return; }
    const hitEl = e.target.closest('.obj');
    if (tool === 'select' || (hitEl && !['pen', 'highlight', 'whiteout', 'edittext'].includes(tool) && hitEl.dataset.id)) {
      if (!hitEl) { select(null); return; }
      const o = byId(hitEl.dataset.id); if (!o) return;
      if (tool !== 'select') setTool('select');
      select(o.id);
      dragObj(e, P, o, e.target.dataset.h);
      return;
    }
    e.preventDefault();
    if (tool === 'text') { snap(); const o = { id: uid(), page: pi, type: 'text', x, y: y - D.size * .6, w: 10, h: D.size * LH, text: '', size: D.size, font: D.font, bold: D.bold, italic: D.italic, color: D.color }; objs.push(o); selId = o.id; drawPage(pi); startEdit(o, true); setToolQuiet('select'); return; }
    if (tool === 'note') { const txt = await askNote(''); if (txt == null) return; snap(); const o = { id: uid(), page: pi, type: 'note', x: x - 11, y: y - 11, w: 22, h: 22, text: txt }; objs.push(o); setToolQuiet('select'); select(o.id); return; }
    if (tool === 'stamp') { const s = await stampDialog(); if (!s) return; snap(); const o = { id: uid(), page: pi, type: 'stamp', x, y, w: 100, h: 30, ...s }; objs.push(o); setToolQuiet('select'); select(o.id); return; }
    if (tool === 'edittext') { editExisting(P, x, y); return; }
    if (tool === 'pen') { penDraw(e, P, x, y); return; }
    if (['whiteout', 'highlight', 'rect', 'ellipse', 'link', 'line', 'arrow'].includes(tool)) dragCreate(e, P, x, y);
  }
  const setToolQuiet = t => { tool = t; for (const [k, b] of Object.entries(toolBtns)) { b.classList.toggle('on', k === t); b.setAttribute('aria-pressed', String(k === t)); } scroller.dataset.tool = t; hint(''); pages.forEach(P => P.ov.classList.remove('textmode')); };

  function capture(e, move, up) {
    const tgt = e.target; try { tgt.setPointerCapture(e.pointerId); } catch {}
    const mv = ev => move(ev), u = ev => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', u); up && up(ev); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', u);
  }
  function dragObj(e, P, o, handle) {
    const [sx, sy] = pt(e, P); const start = JSON.parse(JSON.stringify(o)); let moved = false;
    capture(e, ev => {
      const [x, y] = pt(ev, P); const dx = x - sx, dy = y - sy;
      if (!moved && Math.hypot(dx, dy) * Z < 3) return;
      if (!moved) { snap(); moved = true; }
      if (handle === 'p1') { o.x1 = start.x1 + dx; o.y1 = start.y1 + dy; }
      else if (handle === 'p2') { o.x2 = start.x2 + dx; o.y2 = start.y2 + dy; }
      else if (handle === 'se') {
        if (o.type === 'text' || o.type === 'stamp') { o.size = Math.max(4, start.size * Math.max(.1, (start.w + dx) / start.w)); }
        else if (o.type === 'image' && !ev.shiftKey) { const k = Math.max(8 / start.w, (start.w + dx) / start.w); o.w = start.w * k; o.h = start.h * k; }
        else { o.w = Math.max(4, start.w + dx); o.h = Math.max(4, start.h + dy); }
      } else {
        if (o.x1 != null) { o.x1 = start.x1 + dx; o.x2 = start.x2 + dx; o.y1 = start.y1 + dy; o.y2 = start.y2 + dy; }
        else if (o.pts) o.pts = start.pts.map(p => [p[0] + dx, p[1] + dy]);
        else { o.x = start.x + dx; o.y = start.y + dy; }
      }
      drawPage(o.page);
    }, () => { if (!moved && o.type === 'text' && e.detail >= 2) startEdit(o); if (!moved && o.type === 'note') editNote(o); if (!moved && o.type === 'link' && e.detail >= 2) editLink(o); });
  }
  function dragCreate(e, P, sx, sy) {
    const pi = P.n - 1; const t = tool;
    const o = { id: uid(), page: pi, type: t, x: sx, y: sy, w: 1, h: 1 };
    if (t === 'line' || t === 'arrow') Object.assign(o, { x1: sx, y1: sy, x2: sx, y2: sy, stroke: D.stroke, sw: D.sw });
    if (t === 'rect' || t === 'ellipse') Object.assign(o, { stroke: D.stroke, sw: D.sw, fill: D.fillOn ? D.fill || '#ffffff' : '' });
    if (t === 'whiteout') o.fill = '#ffffff';
    if (t === 'highlight') o.color = D.hl;
    snap(); objs.push(o);
    capture(e, ev => {
      const [x, y] = pt(ev, P);
      if (o.x1 != null) { o.x2 = x; o.y2 = y; if (ev.shiftKey) { if (Math.abs(x - sx) > Math.abs(y - sy)) o.y2 = sy; else o.x2 = sx; } }
      else { o.x = Math.min(sx, x); o.y = Math.min(sy, y); o.w = Math.abs(x - sx); o.h = Math.abs(y - sy); if (ev.shiftKey && (t === 'rect' || t === 'ellipse')) o.w = o.h = Math.max(o.w, o.h); }
      drawPage(pi);
    }, async () => {
      const tiny = o.x1 != null ? Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 3 : o.w < 3 || o.h < 3;
      if (tiny) { objs = objs.filter(q => q !== o); undo.pop(); drawPage(pi); return; }
      if (t === 'link') { const ok = await editLink(o, true); if (!ok) { objs = objs.filter(q => q !== o); undo.pop(); drawPage(pi); return; } }
      if (t !== 'highlight' && t !== 'whiteout') setToolQuiet('select');
      select(o.id);
    });
  }
  function penDraw(e, P, sx, sy) {
    const o = { id: uid(), page: P.n - 1, type: 'pen', pts: [[sx, sy]], stroke: D.pen, sw: D.sw };
    snap(); objs.push(o);
    capture(e, ev => { const p = pt(ev, P); const l = o.pts[o.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) * Z > 1.5) { o.pts.push(p); drawPage(o.page); } },
      () => { if (o.pts.length < 2) o.pts.push([sx + .5, sy + .5]); drawPage(o.page); });
  }
  function placePending(pi, x, y) {
    const p = pending; pending = null; hint('');
    const im = images[p.key]; const w = p.w || Math.min(200, im.w * .75), hh = w * im.h / im.w;
    snap();
    const o = { id: uid(), page: pi, type: 'image', key: p.key, x: x - w / 2, y: y - hh / 2, w, h: hh };
    objs.push(o); setToolQuiet('select'); select(o.id);
  }

  /* ---------- testo ---------- */
  function startEdit(o, isNew) {
    editing = o; selId = o.id;
    drawPage(o.page);
    const el = pages[o.page].ov.querySelector(`[data-id="${o.id}"]`);
    el.contentEditable = 'plaintext-only';
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.classList.add('editing');
    el.dataset.ph = 'Scrivi qui';
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el); if (!isNew) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    el.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); endEdit(); } ev.stopPropagation(); });
    el.addEventListener('input', () => { o.w = el.offsetWidth / Z; o.h = el.offsetHeight / Z; });
    if (!isNew) snap();
    drawProps();
  }
  function endEdit() {
    const o = editing; if (!o) return; editing = null;
    const el = pages[o.page].ov.querySelector(`[data-id="${o.id}"]`);
    if (el) o.text = el.innerText.replace(/\n$/, '');
    if (!o.text.trim()) { objs = objs.filter(q => q !== o); if (selId === o.id) selId = null; }
    drawPage(o.page); drawProps();
  }

  // Testo già presente nel PDF (estratto con pdf.js)
  async function ensureText() {
    for (const P of pages) {
      if (P.textItems) continue;
      const tc = await P.page.getTextContent();
      await renderCanvas(P);
      P.textItems = tc.items.filter(it => it.str && it.str.trim()).map(it => {
        const tx = pdfjsLib.Util.transform(P.vp1.transform, it.transform);
        const fh = Math.hypot(tx[2], tx[3]);
        const horiz = Math.abs(tx[1]) < .01 && Math.abs(tx[2]) < .01 && tx[0] > 0;
        let fam = 'Helvetica', bold = false, italic = false;
        const st = tc.styles[it.fontName]; if (st?.fontFamily === 'serif') fam = 'Times'; if (st?.fontFamily === 'monospace') fam = 'Courier';
        try { const fo = P.page.commonObjs.get(it.fontName); const nm = (fo?.name || '') + ' ' + (fo?.loadedName || ''); bold = /bold|black|heavy|semibold/i.test(nm) || !!fo?.bold; italic = /italic|oblique/i.test(nm) || !!fo?.italic; if (/times|serif|garamond|georgia|cambria|book/i.test(nm) && !/sans/i.test(nm)) fam = 'Times'; if (/courier|mono/i.test(nm)) fam = 'Courier'; } catch {}
        const w = it.width * (P.vp1.scale || 1);
        return { str: it.str, x: tx[4], base: tx[5], size: fh, w, horiz, fam, bold, italic };
      }).filter(t => t.horiz && t.size > 1);
      if (tool === 'edittext') showTextBoxes(P);
    }
  }
  function showTextBoxes(P) {
    P.ov.querySelectorAll('.tbox').forEach(b => b.remove());
    if (tool !== 'edittext') return;
    for (const t of P.textItems || []) P.ov.append(h('div', { class: 'tbox', style: { left: t.x * Z + 'px', top: (t.base - t.size * .9) * Z + 'px', width: t.w * Z + 'px', height: t.size * 1.15 * Z + 'px' } }));
  }
  function replaceItem(pi, t, newText) {
    const pad = Math.max(1, t.size * .08);
    objs.push({ id: uid(), page: pi, type: 'whiteout', x: t.x - pad, y: t.base - t.size * .92, w: t.w + 2 * pad, h: t.size * 1.18, fill: '#ffffff' });
    const o = { id: uid(), page: pi, type: 'text', x: t.x, y: t.base - BASE[t.fam] * t.size, w: t.w, h: t.size * LH, text: newText, size: +t.size.toFixed(2), font: t.fam, bold: t.bold, italic: t.italic, color: '#000000' };
    objs.push(o); return o;
  }
  async function editExisting(P, x, y) {
    await ensureText();
    const t = (P.textItems || []).find(t => x >= t.x - 2 && x <= t.x + t.w + 2 && y >= t.base - t.size && y <= t.base + t.size * .3);
    if (!t) { toast('Nessun testo qui. Prova a cliccare esattamente sopra una parola.'); return; }
    P.textItems = P.textItems.filter(q => q !== t);
    snap();
    const o = replaceItem(P.n - 1, t, t.str);
    setToolQuiet('select'); drawPage(P.n - 1);
    startEdit(o);
  }
  async function findReplace() {
    const q = h('input', { class: 'inp', 'aria-label': 'Cerca' }), r = h('input', { class: 'inp', 'aria-label': 'Sostituisci con' });
    const cs = h('input', { type: 'checkbox' });
    const res = await modal('Trova e sostituisci', h('div', {}, h('label', { class: 'field' }, h('span', { text: 'Cerca' }), q), h('label', { class: 'field' }, h('span', { text: 'Sostituisci con' }), r),
      h('label', { class: 'check' }, cs, ' Distingui maiuscole e minuscole'), h('p', { class: 'muted', text: 'Funziona sui PDF con testo vero (non sulle scansioni). Il testo sostituito viene riscritto con un carattere simile.' })),
      [{ label: 'Annulla', value: null }, { label: 'Sostituisci tutto', value: () => ({ q: q.value, r: r.value, cs: cs.checked }), primary: true }]);
    if (!res || !res.q) return;
    busy('Cerco nel documento…'); await ensureText(); busy();
    const esc = res.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const re = new RegExp(esc, res.cs ? 'g' : 'gi');
    let count = 0; let first = true;
    pages.forEach((P, pi) => {
      P.textItems = P.textItems.filter(t => {
        if (!re.test(t.str)) return true; re.lastIndex = 0;
        if (first) { snap(); first = false; }
        count += (t.str.match(re) || []).length;
        replaceItem(pi, t, t.str.replace(re, res.r)); return false;
      });
    });
    drawAll();
    toast(count ? `${count} sostituzioni fatte. Puoi annullarle con Annulla.` : 'Testo non trovato.', count ? 'ok' : 'err');
  }

  /* ---------- immagini, firme, timbri, link, note ---------- */
  // Prepara un'immagine scelta dal disco; se remember è vero la salva nell'archivio del dispositivo
  async function addImage(file, remember = false) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return addCanvas(c, file.type === 'image/jpeg', remember ? 'image' : null);
  }
  async function addCanvas(c, jpg, remember) {
    const blob = await new Promise(r => c.toBlob(r, jpg ? 'image/jpeg' : 'image/png', .9));
    if (remember) saveAsset(remember, blob, c.width, c.height, !jpg);
    return addBlob(blob, !jpg, c.width, c.height);
  }
  async function addBlob(blob, png, w, hh) {
    const key = uid();
    images[key] = { url: URL.createObjectURL(blob), bytes: new Uint8Array(await blob.arrayBuffer()), png, w, h: hh };
    return key;
  }
  // Archivio delle immagini o firme già usate su questo dispositivo
  async function library(kind) {
    const items = await listAssets(kind);
    if (!items.length) return 'new';
    const urls = [];
    const isSign = kind === 'sign';
    const res = await modal(isSign ? 'Le tue firme' : 'Le tue immagini', close => {
      const grid = h('div', { class: 'lib-grid' });
      const draw = list => grid.replaceChildren(...list.map(a => {
        const u = URL.createObjectURL(a.blob); urls.push(u);
        return h('div', { class: 'lib-item' },
          h('button', { class: 'lib-use', title: 'Usa', onclick: () => close(a) }, h('img', { src: u, alt: isSign ? 'Firma salvata' : 'Immagine salvata' })),
          h('button', { class: 'lib-del', 'aria-label': 'Elimina', title: 'Elimina da questo dispositivo', onclick: async () => { await deleteAsset(a.id); items.splice(items.indexOf(a), 1); if (!items.length) close('new'); else draw(items); }, text: '✕' }));
      }));
      draw(items);
      return h('div', {}, h('p', { class: 'muted', text: isSign ? 'Scegli una firma già usata oppure creane una nuova.' : 'Scegli un’immagine già usata oppure caricane una nuova.' }), grid,
        h('p', { class: 'muted small-note', text: 'Sono salvate solo in questo browser, su questo dispositivo. Su un PC condiviso eliminale con ✕ quando hai finito.' }));
    }, [{ label: 'Annulla', value: null }, { label: isSign ? 'Nuova firma' : 'Carica nuova immagine', value: 'new', primary: true }]);
    setTimeout(() => urls.forEach(u => URL.revokeObjectURL(u)), 1000);
    return res;
  }
  async function useSaved(a, w) {
    touchAsset(a.id);
    const key = await addBlob(a.blob, a.png, a.w, a.h);
    pending = { type: 'image', key, w };
    hint(a.kind === 'sign' ? 'Clicca sulla pagina dove vuoi mettere la firma.' : 'Clicca sulla pagina dove vuoi mettere l’immagine.');
  }
  async function imageDialog() {
    setToolQuiet('select');
    const pick = await library('image');
    if (pick === 'new') fileImg.click();
    else if (pick) useSaved(pick);
  }
  async function signDialog() {
    setToolQuiet('select');
    const pick = await library('sign');
    if (pick && pick !== 'new') return useSaved(pick, 160);
    if (pick !== 'new') return;
    const c = await createSignature(); if (!c) return;
    const key = await addCanvas(c, false, 'sign');
    pending = { type: 'image', key, w: 160 }; hint('Clicca sulla pagina dove vuoi mettere la firma.');
  }
  async function stampDialog() {
    const txt = h('select', { class: 'inp', 'aria-label': 'Testo del timbro' }, ['APPROVATO', 'RICEVUTO', 'PAGATO', 'VISTO', 'BOZZA', 'COPIA', 'ANNULLATO', 'RISERVATO', 'Altro…'].map(t => h('option', { value: t, text: t })));
    const custom = h('input', { class: 'inp', placeholder: 'Testo personalizzato', hidden: true });
    txt.addEventListener('change', () => custom.hidden = txt.value !== 'Altro…');
    const color = h('select', { class: 'inp' }, [['#c62828', 'Rosso'], ['#1f4fd8', 'Blu'], ['#2e7d32', 'Verde'], ['#222222', 'Nero']].map(([v, t]) => h('option', { value: v, text: t })));
    const date = h('input', { type: 'checkbox' }); date.checked = true;
    const who = h('input', { class: 'inp', placeholder: 'Nome (facoltativo)' });
    return modal('Timbro', h('div', {}, h('label', { class: 'field' }, h('span', { text: 'Testo' }), txt, custom), h('label', { class: 'field' }, h('span', { text: 'Colore' }), color),
      h('label', { class: 'check' }, date, ' Aggiungi la data di oggi'), h('label', { class: 'field' }, h('span', { text: 'Firmato da' }), who)),
      [{ label: 'Annulla', value: null }, { label: 'Inserisci', primary: true, value: () => ({ text: (txt.value === 'Altro…' ? custom.value : txt.value).trim() || 'TIMBRO', color: color.value, size: 16, sub: [date.checked ? today() : '', who.value.trim()].filter(Boolean).join(' · ') }) }]);
  }
  async function editLink(o, isNew) {
    const kind = h('select', { class: 'inp' }, [['url', 'Sito web'], ['mail', 'Email'], ['tel', 'Telefono'], ['page', 'Pagina di questo PDF']].map(([v, t]) => h('option', { value: v, text: t })));
    const val = h('input', { class: 'inp', placeholder: 'https://…' });
    if (o.dest) { kind.value = 'page'; val.value = o.dest; } else if (o.url?.startsWith('mailto:')) { kind.value = 'mail'; val.value = o.url.slice(7); } else if (o.url?.startsWith('tel:')) { kind.value = 'tel'; val.value = o.url.slice(4); } else if (o.url) val.value = o.url;
    kind.addEventListener('change', () => val.placeholder = { url: 'https://…', mail: 'nome@esempio.it', tel: '+39 02 1234567', page: '1-' + pages.length }[kind.value]);
    const r = await modal(isNew ? 'Nuovo link' : 'Modifica link', h('div', {}, h('label', { class: 'field' }, h('span', { text: 'Tipo' }), kind), h('label', { class: 'field' }, h('span', { text: 'Destinazione' }), val)),
      [{ label: 'Annulla', value: null }, { label: 'OK', primary: true, value: () => ({ k: kind.value, v: val.value.trim() }) }]);
    if (!r || !r.v) return false;
    if (!isNew) snap();
    o.url = null; o.dest = null;
    if (r.k === 'page') { const n = parseInt(r.v); if (!(n >= 1 && n <= pages.length)) { toast('Numero di pagina non valido.', 'err'); return false; } o.dest = n; }
    else o.url = r.k === 'mail' ? 'mailto:' + r.v : r.k === 'tel' ? 'tel:' + r.v.replace(/\s/g, '') : /^[a-z]+:/i.test(r.v) ? r.v : 'https://' + r.v;
    redraw(o); return true;
  }
  const askNote = v => { const t = h('textarea', { class: 'inp', rows: 4, 'aria-label': 'Testo della nota' }, v); return modal('Nota', t, [{ label: 'Annulla', value: null }, { label: 'OK', primary: true, value: () => t.value }]); };
  async function editNote(o) { const t = await askNote(o.text); if (t != null) { snap(); o.text = t; redraw(o); } }

  /* ---------- barra delle proprietà ---------- */
  function drawProps() {
    const o = byId(selId);
    const t = o ? o.type : tool;
    const set = (k, v, dk = k) => { if (o) { snap(); o[k] = v; redraw(o); } D[dk] = v; };
    const color = (label, val, fn) => h('label', { class: 'pp' }, h('span', { text: label }), h('input', { type: 'color', value: val || '#000000', oninput: e => fn(e.target.value), onchange: () => {} }));
    const items = [];
    if (t === 'text' || t === 'edittext') {
      const src = o || D;
      items.push(h('label', { class: 'pp' }, h('span', { text: 'Carattere' }), h('select', { onchange: e => set('font', e.target.value) }, ['Helvetica', 'Times', 'Courier'].map(f => h('option', { value: f, text: f, selected: src.font === f })))),
        h('label', { class: 'pp' }, h('span', { text: 'Dimensione' }), h('input', { type: 'number', min: 4, max: 200, step: 1, value: Math.round((o ? o.size : D.size) * 10) / 10, onchange: e => set('size', Math.max(4, +e.target.value || 12)) })),
        h('button', { class: 'tog' + (src.bold ? ' on' : ''), 'aria-pressed': String(!!src.bold), title: 'Grassetto', onclick: () => { set('bold', !src.bold); drawProps(); }, html: '<b>G</b>' }),
        h('button', { class: 'tog' + (src.italic ? ' on' : ''), 'aria-pressed': String(!!src.italic), title: 'Corsivo', onclick: () => { set('italic', !src.italic); drawProps(); }, html: '<i>C</i>' }),
        color('Colore', src.color, v => set('color', v)));
    }
    if (['rect', 'ellipse', 'line', 'arrow'].includes(t)) {
      const src = o || { stroke: D.stroke, sw: D.sw, fill: D.fillOn ? D.fill || '#ffffff' : '' };
      items.push(color('Bordo', src.stroke, v => set('stroke', v)),
        h('label', { class: 'pp' }, h('span', { text: 'Spessore' }), h('input', { type: 'number', min: .5, max: 30, step: .5, value: src.sw, onchange: e => set('sw', Math.max(.5, +e.target.value || 1)) })));
      if (t === 'rect' || t === 'ellipse') {
        const on = !!src.fill;
        items.push(h('label', { class: 'pp check' }, h('input', { type: 'checkbox', checked: on, onchange: e => { const v = e.target.checked ? (D.fill || '#ffffff') : ''; if (o) { snap(); o.fill = v; redraw(o); } D.fillOn = e.target.checked; drawProps(); } }), h('span', { text: 'Riempimento' })));
        if (on) items.push(color('Colore riempimento', src.fill, v => { D.fill = v; set('fill', v, 'fill'); }));
      }
    }
    if (t === 'pen') items.push(color('Colore', o ? o.stroke : D.pen, v => o ? set('stroke', v) : (D.pen = v)), h('label', { class: 'pp' }, h('span', { text: 'Spessore' }), h('input', { type: 'number', min: .5, max: 30, step: .5, value: o ? o.sw : D.sw, onchange: e => set('sw', Math.max(.5, +e.target.value || 1)) })));
    if (t === 'highlight') items.push(h('div', { class: 'pp swatches' }, h('span', { text: 'Colore' }), ...['#ffe14d', '#7dff8a', '#7ad0ff', '#ff8ad8'].map(c => h('button', { class: 'sw' + ((o ? o.color : D.hl) === c ? ' on' : ''), style: { background: c }, 'aria-label': 'Colore ' + c, onclick: () => { if (o) { snap(); o.color = c; redraw(o); } D.hl = c; drawProps(); } }))));
    if (t === 'whiteout' && o) items.push(color('Colore', o.fill, v => set('fill', v, 'wfill')));
    if (t === 'stamp' && o) items.push(color('Colore', o.color, v => set('color', v, 'scolor')));
    if (t === 'link' && o) items.push(h('button', { class: 'btn small', onclick: () => editLink(o), text: 'Modifica destinazione' }));
    if (t === 'note' && o) items.push(h('button', { class: 'btn small', onclick: () => editNote(o), text: 'Modifica testo' }));
    if (t === 'text' && o && !editing) items.push(h('button', { class: 'btn small', onclick: () => startEdit(o), text: 'Modifica testo' }));
    if (o) items.push(h('span', { class: 'sep' }),
      h('button', { class: 'btn small', onclick: () => { snap(); const c = JSON.parse(JSON.stringify(o)); c.id = uid(); const d = 12; if (c.x1 != null) { c.x1 += d; c.x2 += d; c.y1 += d; c.y2 += d; } else if (c.pts) c.pts = c.pts.map(p => [p[0] + d, p[1] + d]); else { c.x += d; c.y += d; } objs.push(c); select(c.id); }, text: 'Duplica' }),
      h('button', { class: 'btn small danger', onclick: () => delSel(), text: 'Elimina' }));
    props.replaceChildren(...items);
  }
  function delSel() { const o = byId(selId); if (!o) return; snap(); objs = objs.filter(q => q !== o); selId = null; redraw(o); }
  function doUndo() { if (editing) endEdit(); if (!undo.length) return; redo.push(JSON.stringify(objs)); objs = JSON.parse(undo.pop()); selId = null; drawAll(); }
  function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(objs)); objs = JSON.parse(redo.pop()); selId = null; drawAll(); }

  const onKey = e => {
    if (!document.body.contains(work)) { window.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll); return; }
    if (editing || e.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('.modal-wrap')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selId) { e.preventDefault(); delSel(); }
    else if (e.key === 'Escape') { pending = null; setTool('select'); }
    else if (selId && e.key.startsWith('Arrow')) {
      e.preventDefault(); const o = byId(selId); const d = e.shiftKey ? 10 : 1; const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
      snap(); if (o.x1 != null) { o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy; } else if (o.pts) o.pts = o.pts.map(p => [p[0] + dx, p[1] + dy]); else { o.x += dx; o.y += dy; } redraw(o);
    }
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', e => { if (undo.length && document.body.contains(work)) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- scrittura nel PDF ---------- */
  async function apply() {
    if (editing) endEdit();
    if (!objs.length) return toast('Non hai ancora fatto modifiche.', 'err');
    busy('Applico le modifiche…');
    try {
      const doc = await PDFDocument.load(f.bytes, { updateMetadata: false });
      const fonts = {}; const embedded = {};
      const font = async key => fonts[key] ||= await doc.embedFont(key);
      const pageRefs = doc.getPages().map(p => p.ref);
      const order = { whiteout: 0, highlight: 1, image: 2, rect: 3, ellipse: 3, line: 4, arrow: 4, pen: 4, stamp: 5, text: 6, link: 7, note: 8 };
      for (const o of [...objs].sort((a, b) => order[a.type] - order[b.type])) {
        const P = pages[o.page], page = doc.getPage(o.page), vp = P.vp1;
        const rot = degrees(P.page.rotate || 0);
        const cv = (x, y) => vp.convertToPdfPoint(x, y);
        const at = (x, y) => { const [px, py] = cv(x, y); return { x: px, y: py }; };
        switch (o.type) {
          case 'whiteout': page.drawRectangle({ ...at(o.x, o.y + o.h), width: o.w, height: o.h, color: hexToRgb(o.fill), rotate: rot }); break;
          case 'highlight': page.drawRectangle({ ...at(o.x, o.y + o.h), width: o.w, height: o.h, color: hexToRgb(o.color), opacity: .45, blendMode: PDFLib.BlendMode.Multiply, rotate: rot }); break;
          case 'rect': { const s = o.sw / 2; page.drawRectangle({ ...at(o.x + s, o.y + o.h - s), width: Math.max(0, o.w - o.sw), height: Math.max(0, o.h - o.sw), borderColor: hexToRgb(o.stroke), borderWidth: o.sw, color: o.fill ? hexToRgb(o.fill) : undefined, rotate: rot }); break; }
          case 'ellipse': { const c = at(o.x + o.w / 2, o.y + o.h / 2); const sideways = (P.page.rotate || 0) % 180 !== 0; const a = Math.max(0, o.w - o.sw) / 2, b = Math.max(0, o.h - o.sw) / 2;
            page.drawEllipse({ ...c, xScale: sideways ? b : a, yScale: sideways ? a : b, borderColor: hexToRgb(o.stroke), borderWidth: o.sw, color: o.fill ? hexToRgb(o.fill) : undefined }); break; }
          case 'line': case 'arrow': {
            const seg = (x1, y1, x2, y2) => page.drawLine({ start: at(x1, y1), end: at(x2, y2), thickness: o.sw, color: hexToRgb(o.stroke), lineCap: PDFLib.LineCapStyle.Round });
            seg(o.x1, o.y1, o.x2, o.y2);
            if (o.type === 'arrow') arrowHead(o).forEach(([x, y]) => seg(x, y, o.x2, o.y2));
            break;
          }
          case 'pen': for (let i = 1; i < o.pts.length; i++) page.drawLine({ start: at(...o.pts[i - 1]), end: at(...o.pts[i]), thickness: o.sw, color: hexToRgb(o.stroke), lineCap: PDFLib.LineCapStyle.Round }); break;
          case 'image': {
            const im = images[o.key];
            const emb = embedded[o.key] ||= im.png ? await doc.embedPng(im.bytes) : await doc.embedJpg(im.bytes);
            page.drawImage(emb, { ...at(o.x, o.y + o.h), width: o.w, height: o.h, rotate: rot }); break;
          }
          case 'text': {
            const fnt = await font(fontFor(o.font, o.bold, o.italic));
            o.text.split('\n').forEach((line, i) => { if (line) page.drawText(safeText(fnt, line), { ...at(o.x, o.y + BASE[o.font] * o.size + i * LH * o.size), size: o.size, font: fnt, color: hexToRgb(o.color), rotate: rot }); });
            break;
          }
          case 'stamp': {
            const fb = await font(StandardFonts.HelveticaBold), fr = await font(StandardFonts.Helvetica);
            const bw = Math.max(1, o.size * .14), col = hexToRgb(o.color);
            page.drawRectangle({ ...at(o.x + bw / 2, o.y + o.h - bw / 2), width: o.w - bw, height: o.h - bw, borderColor: col, borderWidth: bw, opacity: 0, borderOpacity: .9, rotate: rot });
            const t1 = safeText(fb, o.text), w1 = fb.widthOfTextAtSize(t1, o.size);
            const padT = (o.h - (o.sub ? o.size * 1.15 + o.size * .45 * 1.2 : o.size * 1.15)) / 2;
            page.drawText(t1, { ...at(o.x + (o.w - w1) / 2, o.y + padT + o.size * .9), size: o.size, font: fb, color: col, opacity: .9, rotate: rot });
            if (o.sub) { const t2 = safeText(fr, o.sub), s2 = o.size * .45, w2 = fr.widthOfTextAtSize(t2, s2); page.drawText(t2, { ...at(o.x + (o.w - w2) / 2, o.y + padT + o.size * 1.15 + s2 * .95), size: s2, font: fr, color: col, opacity: .9, rotate: rot }); }
            break;
          }
          case 'link': case 'note': {
            const [ax, ay] = cv(o.x, o.y), [bx, by] = cv(o.x + o.w, o.y + o.h);
            const Rect = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
            const dict = o.type === 'link'
              ? { Type: 'Annot', Subtype: 'Link', Rect, Border: [0, 0, 0], F: 4, ...(o.dest ? { Dest: [pageRefs[o.dest - 1], 'Fit'] } : { A: { Type: 'Action', S: 'URI', URI: PDFString.of(o.url) } }) }
              : { Type: 'Annot', Subtype: 'Text', Rect, Contents: PDFLib.PDFHexString.fromText(o.text), Name: 'Comment', C: [1, .85, .2], F: 4, Open: false, M: PDFString.fromDate(new Date()) };
            page.node.addAnnot(doc.context.register(doc.context.obj(dict)));
            break;
          }
        }
      }
      const bytes = await doc.save(); busy();
      window.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll);
      undo = [];
      api.result([{ name: baseName(f.name) + '-modificato.pdf', data: bytes }]);
    } catch (e) { busy(); toast('Errore: ' + e.message, 'err'); console.error(e); }
  }

  // avvio
  requestAnimationFrame(() => { fitWidth(); onScroll(); if (startTool === 'find') { setTool('select'); findReplace(); } else setTool(startTool || 'select'); });
}

function arrowHead(o) {
  const a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), L = 8 + o.sw * 3, s = .45;
  return [[o.x2 - L * Math.cos(a - s), o.y2 - L * Math.sin(a - s)], [o.x2 - L * Math.cos(a + s), o.y2 - L * Math.sin(a + s)]];
}

/* ---------- Creazione firma ---------- */
async function createSignature() {
  const W = 520, H = 190;
  const draw = h('canvas', { width: W * 2, height: H * 2, class: 'sig-canvas', 'aria-label': 'Area per disegnare la firma' });
  const ctx = draw.getContext('2d'); let ink = '#1a2a6c', drawn = false;
  ctx.lineWidth = 4.5; ctx.lineCap = ctx.lineJoin = 'round';
  draw.addEventListener('pointerdown', e => {
    e.preventDefault(); draw.setPointerCapture(e.pointerId);
    const r = draw.getBoundingClientRect(), p = ev => [(ev.clientX - r.left) * draw.width / r.width, (ev.clientY - r.top) * draw.height / r.height];
    let [lx, ly] = p(e); ctx.strokeStyle = ink; ctx.beginPath(); ctx.arc(lx, ly, 1.5, 0, 7); ctx.fill(); drawn = true;
    const mv = ev => { const [x, y] = p(ev); ctx.beginPath(); ctx.moveTo(lx, ly); ctx.quadraticCurveTo(lx, ly, (lx + x) / 2, (ly + y) / 2); ctx.lineTo(x, y); ctx.stroke(); [lx, ly] = [x, y]; };
    const up = () => { draw.removeEventListener('pointermove', mv); draw.removeEventListener('pointerup', up); };
    draw.addEventListener('pointermove', mv); draw.addEventListener('pointerup', up);
  });
  const typed = h('input', { class: 'inp', placeholder: 'Scrivi il tuo nome', 'aria-label': 'Nome per la firma' });
  const typedFont = h('select', { class: 'inp', 'aria-label': 'Stile' }, h('option', { value: '600 {s}px Firma', text: 'Corsivo' }), h('option', { value: 'italic {s}px "Times New Roman", serif', text: 'Classico' }));
  const typedPrev = h('div', { class: 'sig-typed' });
  const updTyped = () => { typedPrev.textContent = typed.value || 'Il tuo nome'; typedPrev.style.font = typedFont.value.replace('{s}', 44); typedPrev.style.color = ink; };
  typed.addEventListener('input', updTyped); typedFont.addEventListener('change', updTyped);
  const upInp = h('input', { type: 'file', accept: 'image/*', class: 'inp' }); const upPrev = h('div', { class: 'sig-typed' });
  const clean = h('input', { type: 'checkbox' }); clean.checked = true;
  let upImg = null;
  upInp.addEventListener('change', async () => { const fl = upInp.files[0]; if (!fl) return; upImg = await createImageBitmap(fl, { imageOrientation: 'from-image' }); upPrev.replaceChildren(h('img', { src: URL.createObjectURL(fl), alt: 'Immagine della firma', style: { maxHeight: '120px', maxWidth: '100%' } })); });
  const tabs = ['Disegna', 'Scrivi', 'Carica immagine'];
  const panels = [
    h('div', {}, draw, h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { ctx.clearRect(0, 0, draw.width, draw.height); drawn = false; }, text: 'Cancella' }), h('span', { class: 'muted', text: 'Usa il mouse, il dito o la penna.' }))),
    h('div', {}, h('div', { class: 'row2' }, typed, typedFont), typedPrev),
    h('div', {}, upInp, h('label', { class: 'check' }, clean, ' Rendi trasparente lo sfondo chiaro (per foto di firme su carta)'), upPrev)];
  let cur = 0;
  const tabBar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map((t, i) => h('button', { role: 'tab', class: 'tab' + (i ? '' : ' on'), 'aria-selected': String(!i), onclick: e => { cur = i; tabBar.querySelectorAll('.tab').forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-selected', String(j === i)); }); panels.forEach((p, j) => p.hidden = j !== i); }, text: t })));
  panels.forEach((p, j) => p.hidden = j !== 0);
  const inks = h('div', { class: 'pp swatches' }, h('span', { text: 'Colore' }), ...['#1a2a6c', '#111111', '#0b6e4f'].map(c => h('button', { class: 'sw' + (c === ink ? ' on' : ''), style: { background: c }, 'aria-label': 'Inchiostro ' + c, onclick: e => { ink = c; inks.querySelectorAll('.sw').forEach(b => b.classList.toggle('on', b === e.target)); updTyped(); } })));
  try { await document.fonts.load('600 44px Firma'); } catch {}
  updTyped();
  const ok = await modal('Crea la firma', h('div', { class: 'sig-box' }, tabBar, ...panels, inks), [{ label: 'Annulla', value: null }, { label: 'Usa questa firma', value: true, primary: true }]);
  if (!ok) return null;
  let c;
  if (cur === 0) { if (!drawn) { toast('Disegna prima la firma.', 'err'); return null; } c = draw; }
  else if (cur === 1) {
    if (!typed.value.trim()) { toast('Scrivi il tuo nome.', 'err'); return null; }
    c = document.createElement('canvas'); const x = c.getContext('2d'); const fnt = typedFont.value.replace('{s}', 120); x.font = fnt;
    c.width = Math.ceil(x.measureText(typed.value).width + 60); c.height = 220; const y = c.getContext('2d'); y.font = fnt; y.fillStyle = ink; y.textBaseline = 'middle'; y.fillText(typed.value, 30, 110);
  } else {
    if (!upImg) { toast('Scegli un’immagine.', 'err'); return null; }
    c = document.createElement('canvas'); const k = Math.min(1, 1600 / upImg.width); c.width = upImg.width * k; c.height = upImg.height * k;
    const x = c.getContext('2d'); x.drawImage(upImg, 0, 0, c.width, c.height);
    if (clean.checked) { const d = x.getImageData(0, 0, c.width, c.height), a = d.data; for (let i = 0; i < a.length; i += 4) { const l = (a[i] + a[i + 1] + a[i + 2]) / 3; if (l > 170) a[i + 3] = 0; else if (l > 120) a[i + 3] = Math.round(255 * (170 - l) / 50); } x.putImageData(d, 0, 0); }
  }
  return trim(c);
}
function trim(c) {
  const x = c.getContext('2d'); const { data, width: w, height: hh } = x.getImageData(0, 0, c.width, c.height);
  let x0 = w, y0 = hh, x1 = 0, y1 = 0;
  for (let y = 0; y < hh; y++) for (let i = 0; i < w; i++) if (data[(y * w + i) * 4 + 3] > 10) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0) return c;
  const p = 6, out = document.createElement('canvas'); out.width = x1 - x0 + 2 * p; out.height = y1 - y0 + 2 * p;
  out.getContext('2d').drawImage(c, x0 - p, y0 - p, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

export const editorTools = [
  { id: 'modifica', cat: 'Modifica e firma', icon: 'edit', title: 'Modifica PDF', desc: 'Scrivi, correggi il testo, aggiungi immagini, forme, link e note.', keys: 'editor testo whiteout bianchetto evidenzia disegna annota', input: 'pdf', mount: (w, f, a) => editor(w, f, a, 'select') },
  { id: 'firma', cat: 'Modifica e firma', icon: 'sign', title: 'Firma PDF', desc: 'Disegna, scrivi o carica la tua firma e mettila sul documento.', keys: 'firma autografa sign', input: 'pdf', mount: (w, f, a) => editor(w, f, a, 'sign') },
  { id: 'trova', cat: 'Modifica e firma', icon: 'find', title: 'Trova e sostituisci', desc: 'Cambia una parola in tutto il documento.', keys: 'cerca sostituisci replace', input: 'pdf', mount: (w, f, a) => editor(w, f, a, 'find') },
];
