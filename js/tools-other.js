// Converti, filigrana, numeri di pagina, intestazioni, sicurezza, metadati, compila moduli, comprimi.
import { h, toast, busy, state, PDFLib, PDFDocument, PDFName, StandardFonts, degrees, rgb, loadPdfJs, renderPage, parseRanges, baseName, hexToRgb, mm, PAGE_SIZES, safeText, displaySize, displayPoint, today, readBytes } from './core.js';

const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { text: label }), input, hint ? h('small', { class: 'muted', text: hint }) : null);
const sel = (opts, value) => { const s = h('select', { class: 'inp' }, opts.map(([v, t]) => h('option', { value: v, text: t }))); if (value != null) s.value = value; return s; };
const num = (value, min, max, step = 1) => h('input', { class: 'inp', type: 'number', value, min, max, step, inputmode: 'decimal' });
const txt = (value = '', ph = '') => h('input', { class: 'inp', value, placeholder: ph });
const chk = (label, on = false) => { const c = h('input', { type: 'checkbox' }); c.checked = on; return [h('label', { class: 'check' }, c, ' ' + label), c]; };

// Pannello opzioni + anteprima della prima pagina elaborata
function optionsLayout(work, f, controls, build, btnLabel, outName) {
  const prev = h('div', { class: 'preview' }, h('p', { class: 'muted', text: 'Anteprima' }));
  let timer;
  const preview = async () => {
    try {
      const bytes = await build(true);
      const pdf = await loadPdfJs(bytes);
      prev.replaceChildren(await renderPage(pdf, 1, 420));
    } catch (e) { prev.replaceChildren(h('p', { class: 'muted', text: e.message })); }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(preview, 350); };
  controls.forEach(c => c.querySelectorAll?.('input,select,textarea').forEach(i => { i.addEventListener('input', later); i.addEventListener('change', later); }));
  const go = async () => {
    busy('Elaboro il PDF…');
    try { const bytes = await build(false); busy(); work.api.result([{ name: outName(f), data: bytes }]); }
    catch (e) { busy(); toast(e.message, 'err'); console.error(e); }
  };
  work.append(h('div', { class: 'split' }, h('div', { class: 'panel' }, ...controls, h('button', { class: 'btn primary big', onclick: go, text: btnLabel })), prev));
  preview();
}

/* ---------- Filigrana ---------- */
async function watermark(work, [f], api) {
  work.api = api;
  const text = txt('RISERVATO'), size = num(60, 6, 300), color = h('input', { type: 'color', class: 'inp color', value: '#d22d2d' });
  const op = h('input', { type: 'range', min: 5, max: 100, value: 30, class: 'range' }), rot = num(45, -180, 180);
  const pos = sel([['c', 'Al centro'], ['m', 'A mosaico su tutta la pagina'], ['t', 'In alto'], ['b', 'In basso']]);
  const fam = sel([['Helvetica', 'Helvetica'], ['Times', 'Times'], ['Courier', 'Courier']]);
  const [bL, bold] = chk('Grassetto', true);
  const pages = txt('', 'tutte');
  const build = async isPrev => {
    const doc = await PDFDocument.load(f.bytes, { updateMetadata: false });
    const font = await doc.embedFont({ Helvetica: bold.checked ? StandardFonts.HelveticaBold : StandardFonts.Helvetica, Times: bold.checked ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman, Courier: bold.checked ? StandardFonts.CourierBold : StandardFonts.Courier }[fam.value]);
    const s = safeText(font, text.value || ' '), fs = +size.value || 40, th = +rot.value || 0, t = th * Math.PI / 180;
    const w = font.widthOfTextAtSize(s, fs), ch = font.heightAtSize(fs, { descender: false });
    const N = doc.getPageCount();
    const list = pages.value.trim() ? parseRanges(pages.value, N) : [...Array(N)].map((_, i) => i + 1);
    for (const n of isPrev ? list.slice(0, 1) : list) {
      const p = doc.getPage(n - 1); const [W, H] = displaySize(p);
      const centres = pos.value === 'm' ? (() => { const a = []; const sx = w * Math.abs(Math.cos(t)) + fs * 2 + 40, sy = fs * 3 + w * Math.abs(Math.sin(t)) * .6; for (let y = sy / 2; y < H + sy; y += sy) for (let x = (Math.round(y / sy) % 2) * sx / 2; x < W + sx; x += sx) a.push([x, y]); return a; })()
        : [[W / 2, pos.value === 't' ? fs + 20 : pos.value === 'b' ? H - fs - 20 : H / 2]];
      for (const [cx, cy] of centres) {
        const sx = cx - w / 2 * Math.cos(t) + ch / 2 * Math.sin(t), sy = cy + w / 2 * Math.sin(t) + ch / 2 * Math.cos(t);
        const [x, y] = displayPoint(p, sx, sy);
        p.drawText(s, { x, y, size: fs, font, color: hexToRgb(color.value), opacity: op.value / 100, rotate: degrees(th + p.getRotation().angle) });
      }
    }
    if (isPrev && list[0] !== 1) { const d2 = await PDFDocument.create(); d2.addPage((await d2.copyPages(doc, [list[0] - 1]))[0]); return d2.save(); }
    return doc.save();
  };
  optionsLayout(work, f, [field('Testo', text), h('div', { class: 'row2' }, field('Dimensione', size), field('Colore', color)),
    field('Trasparenza (opacità %)', op), h('div', { class: 'row2' }, field('Rotazione (gradi)', rot), field('Carattere', fam)), bL,
    field('Posizione', pos), field('Pagine', pages, 'Lascia vuoto per tutte, oppure es. 1-3, 5')],
    build, 'Aggiungi filigrana', f => baseName(f.name) + '-filigrana.pdf');
}

/* ---------- Numeri di pagina / intestazione e piè di pagina ---------- */
function headerFooter(kind) {
  return async (work, [f], api) => {
    work.api = api;
    const isNum = kind === 'numeri';
    const tpl = isNum ? sel([['{n}', '1, 2, 3…'], ['Pagina {n}', 'Pagina 1'], ['Pagina {n} di {t}', 'Pagina 1 di 10'], ['{n} / {t}', '1 / 10'], ['- {n} -', '- 1 -']], '{n}') : txt('{titolo}', '');
    const pos = sel([['bc', 'In basso al centro'], ['br', 'In basso a destra'], ['bl', 'In basso a sinistra'], ['tc', 'In alto al centro'], ['tr', 'In alto a destra'], ['tl', 'In alto a sinistra']], isNum ? 'bc' : 'tc');
    const tpl2 = isNum ? null : txt('Pagina {n} di {t}');
    const pos2 = isNum ? null : sel([['bc', 'In basso al centro'], ['br', 'In basso a destra'], ['bl', 'In basso a sinistra'], ['tc', 'In alto al centro'], ['tr', 'In alto a destra'], ['tl', 'In alto a sinistra']], 'br');
    const size = num(isNum ? 11 : 10, 5, 72), margin = num(12, 0, 100), start = num(1, -9999, 99999);
    const color = h('input', { type: 'color', class: 'inp color', value: '#222222' });
    const fam = sel([['Helvetica', 'Helvetica'], ['Times', 'Times'], ['Courier', 'Courier']]);
    const pages = txt('', 'tutte');
    const [sL, skipFirst] = chk('Salta la prima pagina (copertina)');
    const [mL, mirror] = chk('Pagine affiancate: sinistra/destra alternate (per la stampa fronte/retro)');
    const build = async isPrev => {
      const doc = await PDFDocument.load(f.bytes, { updateMetadata: false });
      const font = await doc.embedFont({ Helvetica: StandardFonts.Helvetica, Times: StandardFonts.TimesRoman, Courier: StandardFonts.Courier }[fam.value]);
      const N = doc.getPageCount(); const fs = +size.value || 10, m = mm(+margin.value || 0);
      let list = pages.value.trim() ? parseRanges(pages.value, N) : [...Array(N)].map((_, i) => i + 1);
      if (skipFirst.checked) list = list.filter(n => n !== 1);
      const total = list.length, title = doc.getTitle() || baseName(f.name);
      const items = [[tpl.value, pos.value]]; if (!isNum && tpl2.value.trim()) items.push([tpl2.value, pos2.value]);
      list.forEach((n, k) => {
        if (isPrev && k > 0) return;
        const p = doc.getPage(n - 1); const [W, H] = displaySize(p);
        for (const [t, ps] of items) {
          if (!t.trim()) continue;
          const s = safeText(font, t.replaceAll('{n}', String(+start.value + k)).replaceAll('{t}', String(total + +start.value - 1)).replaceAll('{data}', today()).replaceAll('{titolo}', title).replaceAll('{file}', f.name));
          const w = font.widthOfTextAtSize(s, fs);
          let hpos = ps[1]; if (mirror.checked && hpos !== 'c' && (+start.value + k) % 2 === 0) hpos = hpos === 'l' ? 'r' : 'l';
          const px = hpos === 'l' ? m : hpos === 'r' ? W - m - w : (W - w) / 2;
          const py = ps[0] === 't' ? m + font.heightAtSize(fs, { descender: false }) : H - m;
          const [x, y] = displayPoint(p, px, py);
          p.drawText(s, { x, y, size: fs, font, color: hexToRgb(color.value), rotate: degrees(p.getRotation().angle) });
        }
      });
      if (isPrev && list[0] && list[0] !== 1) { const d2 = await PDFDocument.create(); d2.addPage((await d2.copyPages(doc, [list[0] - 1]))[0]); return d2.save(); }
      return doc.save();
    };
    const ctr = isNum
      ? [field('Formato', tpl), field('Posizione', pos), h('div', { class: 'row2' }, field('Primo numero', start), field('Dimensione', size))]
      : [field('Intestazione / testo 1', tpl, 'Segnaposto: {n} pagina, {t} totale, {data} oggi, {titolo}, {file}'), field('Posizione testo 1', pos), field('Testo 2 (facoltativo)', tpl2), field('Posizione testo 2', pos2), h('div', { class: 'row2' }, field('Primo numero {n}', start), field('Dimensione', size))];
    optionsLayout(work, f, [...ctr, h('div', { class: 'row2' }, field('Margine (mm)', margin), field('Colore', color)), field('Carattere', fam), field('Pagine', pages, 'Lascia vuoto per tutte'), sL, mL],
      build, isNum ? 'Aggiungi i numeri' : 'Aggiungi i testi', f => baseName(f.name) + (isNum ? '-numerato.pdf' : '-intestato.pdf'));
  };
}

/* ---------- PDF → immagini ---------- */
async function pdfToImg(work, [f], api) {
  const pdf = await loadPdfJs(f.bytes);
  const fmt = sel([['jpg', 'JPG'], ['png', 'PNG']]), dpi = sel([['72', '72 DPI (schermo)'], ['150', '150 DPI (buona)'], ['300', '300 DPI (stampa)']], '150');
  const q = h('input', { type: 'range', min: 40, max: 100, value: 90, class: 'range' }), pages = txt('', 'tutte (' + pdf.numPages + ')');
  const go = async () => {
    let list; try { list = pages.value.trim() ? parseRanges(pages.value, pdf.numPages) : [...Array(pdf.numPages)].map((_, i) => i + 1); } catch (e) { return toast(e.message, 'err'); }
    const outs = [];
    for (const n of list) {
      busy(`Converto la pagina ${n} di ${pdf.numPages}…`);
      const page = await pdf.getPage(n); const vp = page.getViewport({ scale: +dpi.value / 72 });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise(r => c.toBlob(r, fmt.value === 'png' ? 'image/png' : 'image/jpeg', q.value / 100));
      outs.push({ name: `${baseName(f.name)}-pagina-${n}.${fmt.value}`, data: new Uint8Array(await blob.arrayBuffer()) });
      c.width = c.height = 0;
    }
    busy(); api.result(outs);
  };
  work.append(h('div', { class: 'panel' }, h('div', { class: 'row2' }, field('Formato', fmt), field('Risoluzione', dpi)), field('Qualità JPG', q), field('Pagine', pages, 'es. 1-3, 5 — vuoto per tutte'),
    h('button', { class: 'btn primary big', onclick: go, text: 'Converti in immagini' })));
}

/* ---------- Immagini → PDF ---------- */
async function imgToPdf(work, files, api) {
  const list = files.map(file => ({ file, url: URL.createObjectURL(file) }));
  const ul = h('div', { class: 'thumbs' });
  const draw = () => ul.replaceChildren(...list.map((it, i) => h('figure', { class: 'th' },
    h('div', { class: 'thumb-box' }, h('img', { src: it.url, alt: it.file.name })), h('figcaption', { text: `${i + 1} · ${it.file.name.slice(0, 18)}` }),
    h('div', { class: 'th-tools' },
      h('button', { class: 'mini', 'aria-label': 'Sposta a sinistra', onclick: () => { if (i) { list.splice(i - 1, 0, list.splice(i, 1)[0]); draw(); } }, text: '←' }),
      h('button', { class: 'mini', 'aria-label': 'Togli', onclick: () => { list.splice(i, 1); draw(); }, text: '✕' }),
      h('button', { class: 'mini', 'aria-label': 'Sposta a destra', onclick: () => { if (i < list.length - 1) { list.splice(i + 1, 0, list.splice(i, 1)[0]); draw(); } }, text: '→' })))));
  const size = sel([['fit', 'Come l’immagine'], ...Object.keys(PAGE_SIZES).map(k => [k, k])], 'A4');
  const orient = sel([['auto', 'Automatico'], ['p', 'Verticale'], ['l', 'Orizzontale']]);
  const margin = sel([['0', 'Nessun margine'], ['10', 'Piccolo (10 mm)'], ['20', 'Grande (20 mm)']], '10');
  const addInp = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { for (const file of addInp.files) list.push({ file, url: URL.createObjectURL(file) }); draw(); addInp.value = ''; } });
  const go = async () => {
    if (!list.length) return toast('Aggiungi almeno un’immagine.', 'err');
    const doc = await PDFDocument.create();
    try {
      for (const [i, it] of list.entries()) {
        busy(`Aggiungo l’immagine ${i + 1} di ${list.length}…`);
        // passa per un canvas: rispetta l'orientamento delle foto del telefono e converte ogni formato
        const bmp = await createImageBitmap(it.file, { imageOrientation: 'from-image' });
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0);
        const isPng = it.file.type === 'image/png';
        const blob = await new Promise(r => c.toBlob(r, isPng ? 'image/png' : 'image/jpeg', .92));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const img = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        const iw = img.width * .75, ih = img.height * .75; // 96 dpi -> punti
        let [pw, ph] = size.value === 'fit' ? [iw, ih] : PAGE_SIZES[size.value];
        const land = orient.value === 'l' || (orient.value === 'auto' && iw > ih);
        if (size.value !== 'fit' && land !== pw > ph) [pw, ph] = [ph, pw];
        const m = size.value === 'fit' ? 0 : mm(+margin.value);
        const k = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih, size.value === 'fit' ? 1 : Infinity);
        const page = doc.addPage([pw, ph]);
        page.drawImage(img, { x: (pw - iw * k) / 2, y: (ph - ih * k) / 2, width: iw * k, height: ih * k });
        c.width = c.height = 0; bmp.close();
      }
      const bytes = await doc.save(); busy();
      api.result([{ name: list.length === 1 ? baseName(list[0].file.name) + '.pdf' : 'immagini.pdf', data: bytes }]);
    } catch (e) { busy(); toast('Errore con un’immagine: ' + e.message, 'err'); }
  };
  work.append(h('div', { class: 'bar' }, h('button', { class: 'btn', onclick: () => addInp.click(), text: '+ Aggiungi immagini' }), addInp,
    h('label', { class: 'field inline' }, h('span', { text: 'Formato' }), size), h('label', { class: 'field inline' }, h('span', { text: 'Orientamento' }), orient), h('label', { class: 'field inline' }, h('span', { text: 'Margini' }), margin)),
    ul, h('div', { class: 'actionbar' }, h('span'), h('button', { class: 'btn primary big', onclick: go, text: 'Crea il PDF' })));
  draw();
}

/* ---------- Proteggi / Sproteggi ---------- */
async function protect(work, [f], api) {
  const pw = h('input', { class: 'inp', type: 'password', autocomplete: 'new-password' }), pw2 = h('input', { class: 'inp', type: 'password', autocomplete: 'new-password' });
  const owner = h('input', { class: 'inp', type: 'password', autocomplete: 'new-password' });
  const perms = [['printing', 'Stampa'], ['copying', 'Copia di testo e immagini'], ['modifying', 'Modifica del contenuto'], ['annotating', 'Commenti e annotazioni'], ['fillingForms', 'Compilazione dei moduli'], ['documentAssembly', 'Riorganizzazione delle pagine']].map(([k, l]) => [k, ...chk(l, true)]);
  const go = async () => {
    if (!pw.value) return toast('Scegli una password.', 'err');
    if (pw.value !== pw2.value) return toast('Le due password non coincidono.', 'err');
    busy('Proteggo il file…');
    try {
      const doc = await PDFDocument.load(f.bytes, { updateMetadata: false });
      const permissions = Object.fromEntries(perms.map(([k, , c]) => [k, k === 'printing' ? (c.checked ? 'highResolution' : false) : c.checked]));
      doc.encrypt({ userPassword: pw.value, ownerPassword: owner.value || pw.value + '#' + crypto.getRandomValues(new Uint32Array(2)).join(''), permissions });
      const bytes = await doc.save(); busy();
      api.result([{ name: baseName(f.name) + '-protetto.pdf', data: bytes }]);
    } catch (e) { busy(); toast(e.message, 'err'); }
  };
  work.append(h('div', { class: 'panel narrow' },
    field('Password per aprire il file', pw), field('Ripeti la password', pw2),
    h('details', {}, h('summary', { text: 'Permessi (facoltativo)' }), h('p', { class: 'muted', text: 'Limitano cosa si può fare dopo l’apertura. Non tutti i programmi li rispettano.' }), ...perms.map(p => p[1]),
      field('Password del proprietario (per cambiare i permessi)', owner, 'Se la lasci vuota ne viene creata una casuale.')),
    h('p', { class: 'muted', text: 'Cifratura AES a 256 bit. Conserva la password: se la perdi il file non si potrà più aprire.' }),
    h('button', { class: 'btn primary big', onclick: go, text: 'Proteggi il PDF' })));
}
async function unprotect(work, [f], api) {
  if (!f.wasEncrypted) {
    work.append(h('div', { class: 'panel narrow' }, h('p', { text: 'Questo PDF non è protetto da password: non c’è niente da togliere.' }), h('button', { class: 'btn', onclick: () => api.reset(), text: 'Scegli un altro file' })));
    return;
  }
  api.result([{ name: baseName(f.name) + '-sbloccato.pdf', data: f.bytes }]);
}

/* ---------- Metadati ---------- */
async function metadata(work, [f], api) {
  const doc = await PDFDocument.load(f.bytes, { updateMetadata: false });
  const dt = d => d ? d.toLocaleString('it-IT') : '—';
  const F = { title: txt(doc.getTitle() || ''), author: txt(doc.getAuthor() || ''), subject: txt(doc.getSubject() || ''), keywords: txt(doc.getKeywords() || ''), creator: txt(doc.getCreator() || ''), producer: txt(doc.getProducer() || '') };
  const [cL, clear] = chk('Rimuovi tutti i metadati (anche quelli nascosti XMP)');
  const go = async () => {
    busy('Salvo…');
    try {
      const d = await PDFDocument.load(f.bytes, { updateMetadata: false });
      if (clear.checked) {
        const info = d.getInfoDict(); for (const k of info.keys()) info.delete(k);
        d.catalog.delete(PDFName.of('Metadata'));
      } else {
        d.setTitle(F.title.value); d.setAuthor(F.author.value); d.setSubject(F.subject.value);
        d.setKeywords(F.keywords.value.split(/[,;]\s*/).filter(Boolean)); d.setCreator(F.creator.value); d.setProducer(F.producer.value); d.setModificationDate(new Date());
      }
      const bytes = await d.save(); busy();
      api.result([{ name: f.name, data: bytes }]);
    } catch (e) { busy(); toast(e.message, 'err'); }
  };
  work.append(h('div', { class: 'panel narrow' },
    field('Titolo', F.title), field('Autore', F.author), field('Oggetto', F.subject), field('Parole chiave', F.keywords, 'Separate da virgole'),
    h('div', { class: 'row2' }, field('Applicazione di origine', F.creator), field('Produttore PDF', F.producer)),
    h('p', { class: 'muted', text: `Creato: ${dt(doc.getCreationDate())} · Modificato: ${dt(doc.getModificationDate())} · ${doc.getPageCount()} pagine` }),
    cL, h('button', { class: 'btn primary big', onclick: go, text: 'Salva i metadati' })));
}

/* ---------- Compila moduli ---------- */
async function fillForm(work, [f], api) {
  const doc = await PDFDocument.load(f.bytes, { updateMetadata: false });
  const form = doc.getForm();
  const fields = form.getFields();
  if (!fields.length) {
    work.append(h('div', { class: 'panel narrow' }, h('p', { text: 'Questo PDF non contiene campi compilabili.' }),
      h('p', { class: 'muted', text: 'Puoi comunque scriverci sopra e firmarlo con lo strumento Modifica.' }),
      h('a', { class: 'btn primary', href: '#modifica', onclick: () => { state.carry = [f]; }, text: 'Apri in Modifica' })));
    return;
  }
  const pdf = await loadPdfJs(f.bytes);
  const pageRefs = doc.getPages().map(p => p.ref);
  const pageOf = w => {
    const P = w.P(); if (P) { const i = pageRefs.findIndex(r => r === P || r.toString() === P.toString()); if (i >= 0) return i; }
    const ref = doc.context.getObjectRef(w.dict);
    return doc.getPages().findIndex(p => { const a = p.node.Annots(); return a && a.asArray().some(x => x.toString() === ref?.toString()); });
  };
  const controls = []; // {field, get()}
  const width = Math.min(820, work.clientWidth - 8);
  const pagesBox = h('div', { class: 'form-pages' });
  const loose = h('div', { class: 'panel' });
  const wrappers = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i); const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const wrap = h('div', { class: 'form-page', style: { width: vp.width + 'px', height: vp.height + 'px' } }, await renderPage(pdf, i, vp.width));
    wrappers.push({ wrap, vp }); pagesBox.append(wrap);
  }
  const place = (w, el, field) => {
    const pi = pageOf(w); const r = w.getRectangle();
    if (pi < 0 || !wrappers[pi]) { loose.append(h('label', { class: 'field' }, h('span', { text: field.getName() }), el)); return; }
    const { wrap, vp } = wrappers[pi];
    const [x1, y1, x2, y2] = vp.convertToViewportRectangle([r.x, r.y, r.x + r.width, r.y + r.height]);
    Object.assign(el.style, { position: 'absolute', left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px', fontSize: Math.max(9, Math.min(16, Math.abs(y2 - y1) * .65)) + 'px' });
    el.classList.add('ff'); el.title = field.getName(); wrap.append(el);
  };
  for (const fl of fields) {
    const L = PDFLib, type = fl instanceof L.PDFTextField ? 'PDFTextField' : fl instanceof L.PDFCheckBox ? 'PDFCheckBox' : fl instanceof L.PDFDropdown ? 'PDFDropdown' : fl instanceof L.PDFOptionList ? 'PDFOptionList' : fl instanceof L.PDFRadioGroup ? 'PDFRadioGroup' : fl instanceof L.PDFSignature ? 'PDFSignature' : 'other', ro = fl.isReadOnly?.();
    const widgets = fl.acroField.getWidgets();
    try {
      if (type === 'PDFTextField') {
        const el = fl.isMultiline() ? h('textarea', { class: 'ffi' }) : h('input', { class: 'ffi' });
        el.value = fl.getText() || ''; el.disabled = ro; if (fl.getMaxLength()) el.maxLength = fl.getMaxLength();
        place(widgets[0], el, fl);
        for (const w of widgets.slice(1)) { const mirror = h('input', { class: 'ffi', disabled: true }); el.addEventListener('input', () => mirror.value = el.value); place(w, mirror, fl); }
        controls.push(() => { if (!ro) fl.setText(el.value); });
      } else if (type === 'PDFCheckBox') {
        const el = h('input', { type: 'checkbox', class: 'ffc' }); el.checked = fl.isChecked(); el.disabled = ro;
        place(widgets[0], el, fl);
        controls.push(() => { if (!ro) el.checked ? fl.check() : fl.uncheck(); });
      } else if (type === 'PDFDropdown' || type === 'PDFOptionList') {
        const el = h('select', { class: 'ffi', multiple: type === 'PDFOptionList' && fl.isMultiselect?.() }, h('option', { value: '', text: '' }), fl.getOptions().map(o => h('option', { value: o, text: o })));
        const cur = fl.getSelected(); [...el.options].forEach(o => o.selected = cur.includes(o.value)); el.disabled = ro;
        place(widgets[0], el, fl);
        controls.push(() => { if (ro) return; const v = [...el.selectedOptions].map(o => o.value).filter(Boolean); v.length ? fl.select(v.length > 1 ? v : v[0]) : fl.clear(); });
      } else if (type === 'PDFRadioGroup') {
        const opts = fl.getOptions(), cur = fl.getSelected(), name = 'r' + Math.random();
        const els = widgets.map((w, i) => { const el = h('input', { type: 'radio', name, class: 'ffc', value: opts[i] ?? opts[0] }); el.checked = cur != null && el.value === cur; el.disabled = ro; place(w, el, fl); return el; });
        controls.push(() => { if (ro) return; const c = els.find(e => e.checked); c ? fl.select(c.value) : fl.clear(); });
      } else if (type === 'PDFSignature') {
        widgets.forEach(w => place(w, h('div', { class: 'ffsig', text: 'Firma: usa lo strumento Modifica' }), fl));
      }
    } catch (e) { console.warn('Campo non gestito', fl.getName(), e); }
  }
  const [aL, flat] = chk('Appiattisci: i campi diventano testo fisso, non più modificabile');
  const go = async () => {
    busy('Salvo il modulo…');
    try {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      for (const c of controls) { try { c(); } catch (e) { toast('Un campo contiene caratteri non supportati: ' + e.message, 'err'); } }
      form.updateFieldAppearances(font);
      if (flat.checked) form.flatten();
      const bytes = await doc.save(); busy();
      api.result([{ name: baseName(f.name) + '-compilato.pdf', data: bytes }]);
    } catch (e) { busy(); toast(e.message, 'err'); console.error(e); }
  };
  work.append(h('div', { class: 'bar' }, h('span', { class: 'muted', text: `${fields.length} campi trovati. Scrivi direttamente sul documento.` })),
    loose.children.length ? loose : null, pagesBox,
    h('div', { class: 'actionbar' }, aL, h('button', { class: 'btn primary big', onclick: go, text: 'Salva il modulo compilato' })));
  if (!loose.children.length) loose.remove(); else work.insertBefore(h('h3', { text: 'Campi senza posizione' }), loose);
}

/* ---------- Comprimi / scala di grigi (ricostruisce le pagine come immagini) ---------- */
function rasterTool(kind) {
  return async (work, [f], api) => {
    const pdf = await loadPdfJs(f.bytes);
    const isGray = kind === 'grigi';
    const level = sel([['low', 'Leggera (alta qualità, 150 DPI)'], ['mid', 'Media (120 DPI)'], ['high', 'Forte (90 DPI, file molto piccolo)']], isGray ? 'low' : 'mid');
    const [gL, gray] = chk('Converti anche in bianco e nero (scala di grigi)', isGray);
    const go = async () => {
      const [dpi, q] = { low: [150, .8], mid: [120, .65], high: [90, .5] }[level.value];
      const out = await PDFDocument.create();
      for (let i = 1; i <= pdf.numPages; i++) {
        busy(`Elaboro la pagina ${i} di ${pdf.numPages}…`);
        const page = await pdf.getPage(i); const v1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: dpi / 72 });
        const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        if (gray.checked) { const d = ctx.getImageData(0, 0, c.width, c.height), a = d.data; for (let j = 0; j < a.length; j += 4) { const y = a[j] * .299 + a[j + 1] * .587 + a[j + 2] * .114; a[j] = a[j + 1] = a[j + 2] = y; } ctx.putImageData(d, 0, 0); }
        const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
        const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        out.addPage([v1.width, v1.height]).drawImage(img, { x: 0, y: 0, width: v1.width, height: v1.height });
        c.width = c.height = 0;
      }
      const bytes = await out.save(); busy();
      if (!isGray && bytes.length >= f.bytes.length) toast('Il file compresso non è più piccolo dell’originale: il PDF era già ottimizzato.', 'err');
      api.result([{ name: baseName(f.name) + (isGray ? '-grigi.pdf' : '-compresso.pdf'), data: bytes }]);
    };
    work.append(h('div', { class: 'panel narrow' },
      h('p', { text: isGray ? 'Ogni pagina viene ricreata in scala di grigi.' : 'Ideale per PDF di scansioni e foto. Ogni pagina viene ricreata come immagine compressa.' }),
      h('p', { class: 'muted', text: 'Attenzione: nel file risultante il testo non sarà più selezionabile o ricercabile, e i link e i campi dei moduli si perdono.' }),
      field('Livello', level), isGray ? null : gL,
      h('p', { class: 'muted', text: `File originale: ${(f.bytes.length / 1048576).toFixed(2)} MB, ${pdf.numPages} pagine.` }),
      h('button', { class: 'btn primary big', onclick: go, text: isGray ? 'Converti in grigi' : 'Comprimi il PDF' })));
  };
}

export const otherTools = [
  { id: 'compila', cat: 'Modifica e firma', icon: 'form', title: 'Compila moduli', desc: 'Riempi i campi di un modulo PDF e salvalo.', keys: 'form campi', input: 'pdf', mount: fillForm },
  { id: 'filigrana', cat: 'Modifica e firma', icon: 'water', title: 'Filigrana', desc: 'Aggiungi un testo trasparente, come RISERVATO o BOZZA.', keys: 'watermark timbro', input: 'pdf', mount: watermark },
  { id: 'numeri', cat: 'Modifica e firma', icon: 'num', title: 'Numeri di pagina', desc: 'Numera le pagine nella posizione e nel formato che vuoi.', keys: 'numerazione', input: 'pdf', mount: headerFooter('numeri') },
  { id: 'intestazione', cat: 'Modifica e firma', icon: 'head', title: 'Intestazione e piè di pagina', desc: 'Testo fisso in alto o in basso su ogni pagina, con data e numeri.', keys: 'header footer', input: 'pdf', mount: headerFooter('intestazione') },
  { id: 'pdf-jpg', cat: 'Converti', icon: 'image', title: 'Da PDF a JPG', desc: 'Trasforma ogni pagina in un’immagine JPG o PNG.', keys: 'png immagine', input: 'pdf', mount: pdfToImg },
  { id: 'jpg-pdf', cat: 'Converti', icon: 'topdf', title: 'Da JPG a PDF', desc: 'Unisci foto e immagini in un PDF.', keys: 'png foto immagini', input: 'images', mount: imgToPdf },
  { id: 'comprimi', cat: 'Converti', icon: 'extract', title: 'Comprimi', desc: 'Riduci il peso dei PDF scansionati.', keys: 'riduci dimensione peso', input: 'pdf', mount: rasterTool('comprimi') },
  { id: 'grigi', cat: 'Converti', icon: 'image', title: 'Scala di grigi', desc: 'Converti un PDF a colori in bianco e nero.', keys: 'bianco nero', input: 'pdf', mount: rasterTool('grigi') },
  { id: 'proteggi', cat: 'Sicurezza e informazioni', icon: 'lock', title: 'Proteggi con password', desc: 'Cifra il PDF: servirà una password per aprirlo.', keys: 'password cifra', input: 'pdf', mount: protect },
  { id: 'sproteggi', cat: 'Sicurezza e informazioni', icon: 'unlock', title: 'Togli la password', desc: 'Salva una copia senza password (serve conoscerla).', keys: 'sblocca', input: 'pdf', mount: unprotect },
  { id: 'metadati', cat: 'Sicurezza e informazioni', icon: 'info', title: 'Metadati', desc: 'Leggi e modifica titolo, autore e altre proprietà.', keys: 'proprietà autore titolo', input: 'pdf', mount: metadata },
];
