// PDF Libero — home, navigazione e "guscio" comune degli strumenti.
import { h, $, state, toast, busy, openPdf, saveFile, zipFiles, fmtSize, loadPdfJs, renderPage } from './core.js';
import { pageTools } from './tools-pages.js';
import { otherTools } from './tools-other.js';
import { editorTools } from './editor.js';

const TOOLS = [...editorTools, ...pageTools, ...otherTools];
const CATS = ['Modifica e firma', 'Pagine', 'Converti', 'Sicurezza e informazioni'];
const byId = Object.fromEntries(TOOLS.map(t => [t.id, t]));
const main = $('#main');

const ICONS = {
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4', sign: 'M3 17c3-6 5-6 6-3s2 3 4-1 3-3 4 0M3 21h18', form: 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h4',
  water: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z', num: 'M5 4h14v16H5zM9 16h6M10 9l2-1v5', head: 'M5 3h14v18H5zM8 6h8M8 18h8',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', merge: 'M6 3v6l6 5 6-5V3M12 14v7', split: 'M12 3v18M5 7l-3 5 3 5M19 7l3 5-3 5',
  half: 'M5 3h14v18H5zM12 3v18', extract: 'M5 3h9l5 5v13H5zM12 11v7M9 15l3 3 3-3', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  rotate: 'M20 12a8 8 0 1 1-3-6.3M20 4v5h-5', crop: 'M6 2v16h16M2 6h16v16', image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9h.01',
  topdf: 'M5 3h9l5 5v13H5zM8 13h8M8 17h5', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4', unlock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
};
export const icon = (k, size = 22) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<path d="${ICONS[k] || ICONS.topdf}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  return s;
};

/* ---------- Home ---------- */
function home() {
  document.title = 'PDF Libero';
  const q = h('input', { class: 'inp search', type: 'search', placeholder: 'Cerca uno strumento…', 'aria-label': 'Cerca uno strumento' });
  const lists = h('div', { class: 'cats' });
  const draw = () => {
    const f = q.value.trim().toLowerCase();
    lists.replaceChildren(...CATS.map(c => {
      const items = TOOLS.filter(t => t.cat === c && (t.title + ' ' + t.desc + ' ' + (t.keys || '')).toLowerCase().includes(f));
      if (!items.length) return null;
      return h('section', { class: 'cat' }, h('h2', { text: c }), h('div', { class: 'tiles' }, items.map(t =>
        h('a', { class: 'tile', href: '#' + t.id }, h('span', { class: 'ti' }, icon(t.icon)), h('span', {}, h('b', { text: t.title }), h('small', { text: t.desc }))))));
    }).filter(Boolean));
    if (!lists.children.length) lists.append(h('p', { class: 'empty', text: 'Nessuno strumento trovato.' }));
  };
  q.addEventListener('input', draw);
  draw();
  main.replaceChildren(
    h('section', { class: 'hero' },
      h('div', {},
        h('h1', {}, 'Tutti gli strumenti PDF, ', h('mark', { text: 'gratis' }), ' e senza pubblicità.'),
        h('p', { class: 'lead', text: 'Modifica, firma, unisci, dividi e converti i tuoi PDF. Il lavoro avviene nel tuo browser: i documenti non vengono caricati su nessun server.' }),
        q),
      heroArt()),
    lists);
  q.focus({ preventScroll: true });
}

function heroArt() {
  const d = h('div', { class: 'art', 'aria-hidden': 'true' });
  d.innerHTML = `<svg viewBox="0 0 320 240"><defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--paper)"/><stop offset="1" stop-color="var(--paper2)"/></linearGradient></defs>
  <g transform="rotate(-8 120 130)"><rect x="40" y="40" width="140" height="180" rx="6" fill="var(--sheet-back)"/></g>
  <g transform="rotate(4 180 120)"><rect x="110" y="22" width="150" height="196" rx="6" fill="url(#pg)" stroke="var(--line)"/>
  <rect x="128" y="62" width="96" height="14" fill="var(--accent)" opacity=".85"/>
  ${[44, 66, 88, 110, 132, 154].map((y, i) => `<rect x="130" y="${y + 4}" width="${[70, 92, 110, 84, 104, 60][i]}" height="5" rx="2.5" fill="var(--ink)" opacity=".7"/>`).join('')}
  <path d="M132 190c10-14 18-14 22-4s9 8 15-3 10-7 14 2" fill="none" stroke="var(--blue)" stroke-width="3" stroke-linecap="round"/></g>
  <g transform="translate(244 128) rotate(38)"><rect x="-9" y="-58" width="18" height="86" rx="4" fill="var(--ink)"/><rect x="-9" y="-58" width="18" height="22" rx="4" fill="var(--accent)"/><path d="M-7 28h14l-3 14h-8z" fill="var(--accent)"/></g></svg>`;
  return d;
}

/* ---------- Strumento ---------- */
function openTool(t) {
  document.title = t.title + ' – PDF Libero';
  const work = h('div', { class: 'work' });
  main.replaceChildren(
    h('div', { class: 'tool-head' },
      h('a', { class: 'back', href: '#', text: '← Tutti gli strumenti' }),
      h('h1', {}, h('span', { class: 'ti big' }, icon(t.icon, 28)), t.title),
      h('p', { class: 'lead', text: t.long || t.desc })),
    work);

  const api = {
    work,
    reset: () => { state.carry = null; showDrop(); },
    // outputs: [{name, data(Uint8Array|Blob), type:'pdf'|'jpg'|...}]
    result: outs => showResult(t, work, outs, api),
  };
  const start = async files => {
    try {
      let items = files;
      if (t.input !== 'images') {
        busy('Apertura dei file…');
        items = [];
        for (const f of files) items.push(f instanceof Blob ? await openPdf(f) : f);
      }
      busy();
      work.replaceChildren();
      await t.mount(work, items, api);
    } catch (e) { busy(); toast(e.message || String(e), 'err'); console.error(e); showDrop(); }
  };
  const showDrop = () => work.replaceChildren(dropZone(t, start));
  if (state.carry && t.input !== 'images') { const c = state.carry; state.carry = null; start(c); }
  else showDrop();
}

function dropZone(t, onFiles) {
  const isImg = t.input === 'images';
  const multi = t.input === 'pdfs' || isImg;
  const accept = isImg ? 'image/jpeg,image/png,image/webp,image/gif,image/bmp' : 'application/pdf,.pdf';
  const inp = h('input', { type: 'file', accept, multiple: multi, hidden: true, onchange: () => inp.files.length && onFiles([...inp.files]) });
  const z = h('label', { class: 'drop', tabindex: '0' }, inp,
    h('span', { class: 'drop-ic' }, icon(isImg ? 'image' : 'topdf', 40)),
    h('b', { text: isImg ? 'Scegli le immagini' : multi ? 'Scegli i file PDF' : 'Scegli un file PDF' }),
    h('span', { text: 'oppure trascinali qui' }),
    h('small', { text: 'I file restano sul tuo dispositivo.' }));
  z.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
  z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', e => {
    e.preventDefault(); z.classList.remove('over');
    let fs = [...e.dataTransfer.files].filter(f => isImg ? f.type.startsWith('image/') : /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
    if (!fs.length) return toast(isImg ? 'Trascina file immagine.' : 'Trascina file PDF.', 'err');
    if (!multi) fs = fs.slice(0, 1);
    onFiles(fs);
  });
  return z;
}

async function showResult(t, work, outs, api) {
  const total = outs.reduce((s, o) => s + (o.data.size ?? o.data.length), 0);
  const prev = h('div', { class: 'thumbs small' });
  const pdfs = outs.filter(o => /\.pdf$/i.test(o.name));
  const next = h('select', { class: 'inp', 'aria-label': 'Continua con un altro strumento' },
    h('option', { value: '', text: 'Continua con un altro strumento…' }),
    TOOLS.filter(x => x.input !== 'images' && x.id !== t.id).map(x => h('option', { value: x.id, text: x.title })));
  next.addEventListener('change', () => {
    if (!next.value) return;
    state.carry = pdfs.map(o => ({ name: o.name, bytes: o.data }));
    location.hash = next.value;
  });
  work.replaceChildren(h('div', { class: 'result' },
    h('div', { class: 'result-main' },
      h('h2', { text: 'Fatto.' }),
      h('p', { text: `${outs.length === 1 ? 'Il file è pronto' : outs.length + ' file pronti'} (${fmtSize(total)}).` }),
      h('div', { class: 'row wrap' },
        outs.length > 1 ? h('button', { class: 'btn primary big', onclick: async () => { busy('Creo lo ZIP…'); const z = await zipFiles(outs); busy(); saveFile(baseName2(outs[0].name) + '.zip', z); }, text: 'Scarica tutto (ZIP)' })
          : h('button', { class: 'btn primary big', onclick: () => saveFile(outs[0].name, outs[0].data), text: 'Scarica ' + outs[0].name })),
      outs.length > 1 ? h('ul', { class: 'outlist' }, outs.map(o => h('li', {}, h('span', { text: o.name }), h('small', { text: fmtSize(o.data.size ?? o.data.length) }), h('button', { class: 'btn small', onclick: () => saveFile(o.name, o.data), text: 'Scarica' })))) : null,
      h('div', { class: 'row wrap' },
        pdfs.length ? next : null,
        h('button', { class: 'btn', onclick: () => api.reset(), text: 'Ricomincia con un altro file' }))),
    prev));
  if (pdfs.length) {
    try {
      const pdf = await loadPdfJs(pdfs[0].data);
      for (let i = 1; i <= Math.min(pdf.numPages, 8); i++) prev.append(h('figure', { class: 'th' }, await renderPage(pdf, i, 120), h('figcaption', { text: i })));
      if (pdf.numPages > 8) prev.append(h('p', { class: 'muted', text: `… e altre ${pdf.numPages - 8} pagine` }));
    } catch (e) { console.warn(e); }
  } else {
    for (const o of outs.slice(0, 8)) if (/\.(jpe?g|png)$/i.test(o.name)) { const im = h('img', { src: URL.createObjectURL(new Blob([o.data])), alt: o.name }); prev.append(h('figure', { class: 'th' }, im)); }
  }
}
const baseName2 = n => n.replace(/(-\d+)?\.[^.]+$/, '');

function route() {
  const id = location.hash.slice(1);
  window.scrollTo(0, 0);
  if (byId[id]) openTool(byId[id]); else home();
}
window.addEventListener('hashchange', route);
route();
