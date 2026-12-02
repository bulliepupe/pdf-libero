// PDF Libero — funzioni comuni a tutti gli strumenti.
// Tutto avviene nel browser: nessun file viene inviato a un server.
import * as PDFLib from '../vendor/pdf-lib.esm.min.js';
import * as pdfjsLib from '../vendor/pdf.min.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.js', import.meta.url).href;

export { PDFLib, pdfjsLib };
export const { PDFDocument, rgb, degrees, StandardFonts, PDFName, PDFString, PDFArray, PDFNumber, BlendMode } = PDFLib;

export const state = { carry: null }; // file passati da uno strumento al successivo

/* ---------- DOM ---------- */
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v; // solo testo fisso scritto da noi
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
export const $ = (s, r = document) => r.querySelector(s);

export function toast(msg, kind = '') {
  const t = h('div', { class: 'toast ' + kind, role: 'status', text: msg });
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), 3200);
  setTimeout(() => t.remove(), 3700);
}

let busyEl;
export function busy(msg) {
  if (!msg) { busyEl?.remove(); busyEl = null; return; }
  if (!busyEl) { busyEl = h('div', { class: 'busy' }, h('div', { class: 'busy-box' }, h('span', { class: 'spin' }), h('span', { class: 'busy-msg' }))); document.body.append(busyEl); }
  busyEl.querySelector('.busy-msg').textContent = msg;
}

// Finestra di dialogo costruita nella pagina (alert/prompt non funzionano ovunque)
export function modal(title, body, buttons = [{ label: 'OK', value: true, primary: true }]) {
  return new Promise(res => {
    const close = v => { wrap.remove(); res(v); };
    if (typeof body === 'function') body = body(close); // il contenuto può chiudere la finestra con un valore
    const wrap = h('div', { class: 'modal-wrap', onclick: e => { if (e.target === wrap) close(null); } },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h3', { text: title }), body,
        h('div', { class: 'modal-btns' }, buttons.map(b => h('button', { class: b.primary ? 'btn primary' : 'btn', onclick: () => close(typeof b.value === 'function' ? b.value() : b.value), text: b.label })))));
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') close(null); });
    document.body.append(wrap);
    (wrap.querySelector('input,select,textarea') || wrap.querySelector('.btn.primary'))?.focus();
  });
}
export async function askText(title, label, value = '', type = 'text') {
  const inp = h('input', { type, value, class: 'inp', 'aria-label': label });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') e.target.closest('.modal').querySelector('.btn.primary').click(); });
  const r = await modal(title, h('label', { class: 'field' }, h('span', { text: label }), inp), [{ label: 'Annulla', value: null }, { label: 'OK', value: () => inp.value, primary: true }]);
  return r;
}

/* ---------- File ---------- */
export const readBytes = f => f.arrayBuffer().then(b => new Uint8Array(b));
export const baseName = n => n.replace(/\.[^.]+$/, '');
export const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB';

// Apre un PDF; se è protetto chiede la password e restituisce i byte già decifrati.
export async function openPdf(file) {
  let bytes = await readBytes(file);
  let doc;
  try { doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); }
  catch (e) { throw new Error(`"${file.name}" non sembra un PDF valido.`); }
  if (doc.isEncrypted) {
    let pw = '';
    for (let i = 0; i < 4; i++) {
      try {
        const d = await PDFDocument.load(bytes, { password: pw, updateMetadata: false });
        bytes = await d.save();
        return { name: file.name, bytes, wasEncrypted: true };
      } catch {
        busy();
        pw = await askText('PDF protetto', `"${file.name}" è protetto. Inserisci la password${i ? ' (quella inserita non è corretta)' : ''}:`, '', 'password');
        if (pw == null) throw new Error('Operazione annullata: serve la password per aprire il file.');
      }
    }
    throw new Error('Password non corretta.');
  }
  return { name: file.name, bytes, wasEncrypted: false };
}

export function loadPdfJs(bytes) {
  return pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
}

export async function renderPage(pdf, n, width, rotate = 0) {
  const page = await pdf.getPage(n);
  const v1 = page.getViewport({ scale: 1, rotation: (page.rotate + rotate) % 360 });
  const scale = width / v1.width;
  const vp = page.getViewport({ scale: scale * (window.devicePixelRatio > 1 ? 2 : 1), rotation: (page.rotate + rotate) % 360 });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  c.style.width = '100%';
  return c;
}

// "1-3, 5, 8-" -> [1,2,3,5,8,9,...]  (pagine 1-based)
export function parseRanges(str, max) {
  const out = [];
  for (const part of String(str).split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*-\s*(\d*)$/);
    let a, b;
    if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : max; }
    else if (/^\d+$/.test(part)) a = b = +part;
    else throw new Error(`Intervallo non valido: "${part}"`);
    if (a < 1 || b > max || a > b) throw new Error(`Pagine fuori dal documento (1-${max}): "${part}"`);
    for (let i = a; i <= b; i++) out.push(i);
  }
  return out;
}
// "1-3, 4-6" -> [[1,2,3],[4,5,6]]
export const parseGroups = (str, max) => String(str).split(/[,;]+/).map(s => s.trim()).filter(Boolean).map(s => parseRanges(s, max));

/* ---------- Salvataggio ---------- */
let dl; // capacità "downloads" quando la pagina gira dentro Claude
const dlReady = (async () => { try { if (window.claude?.use) dl = await window.claude.use('downloads'); } catch { dl = null; } })();

export async function saveFile(name, data) {
  await Promise.race([dlReady, new Promise(r => setTimeout(r, 50))]);
  const blob = data instanceof Blob ? data : new Blob([data]);
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); toast('File salvato: ' + name, 'ok'); }
    catch (e) { if (e?.code !== 'declined') toast('Impossibile salvare il file qui (' + (e?.code || 'errore') + ').', 'err'); }
    return;
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export async function zipFiles(files) {
  const zip = new window.JSZip();
  for (const f of files) zip.file(f.name, f.data);
  return zip.generateAsync({ type: 'blob' });
}

/* ---------- Varie ---------- */
export const hexToRgb = hex => { const n = parseInt(hex.slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
export const mm = v => v * 72 / 25.4;
export const PAGE_SIZES = { A4: [595.28, 841.89], A3: [841.89, 1190.55], A5: [419.53, 595.28], Lettera: [612, 792], Legale: [612, 1008] };

// Toglie i caratteri che i font standard PDF non sanno scrivere
export function safeText(font, text) {
  const set = new Set(font.getCharacterSet());
  return [...text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')].map(c => c === '\n' || set.has(c.codePointAt(0)) ? c : '?').join('');
}
export const fontFor = (fam = 'Helvetica', bold = false, italic = false) => {
  const map = {
    Helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
    Times: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
    Courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
  }[fam] || [];
  return StandardFonts[map[(bold ? 1 : 0) + (italic ? 2 : 0)] || 'Helvetica'];
};
// Dimensioni della pagina come la vede l'utente (tenendo conto della rotazione)
export function displaySize(page) {
  const b = page.getCropBox(), r = page.getRotation().angle % 180;
  return r ? [b.height, b.width] : [b.width, b.height];
}
// Punto (px da sinistra, py dall'alto) della pagina visualizzata -> coordinate PDF
export function displayPoint(page, px, py) {
  const b = page.getCropBox();
  switch (((page.getRotation().angle % 360) + 360) % 360) {
    case 90: return [b.x + py, b.y + px];
    case 180: return [b.x + b.width - px, b.y + py];
    case 270: return [b.x + b.width - py, b.y + b.height - px];
    default: return [b.x + px, b.y + b.height - py];
  }
}
export const today = () => new Date().toLocaleDateString('it-IT');
