// Archivio locale di firme e immagini (IndexedDB del browser).
// I dati restano su questo dispositivo, in questo browser: non vengono inviati a nessun server.
const DB = 'pdf-libero', ST = 'assets', MAX = 40;
let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const s = r.result.createObjectStore(ST, { keyPath: 'id' }); s.createIndex('kind', 'kind'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(ST, mode); const out = fn(t.objectStore(ST)); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); });
};
const hash = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');

// Elenco per tipo ('sign' | 'image'), dal più usato di recente
export async function listAssets(kind) {
  try { const all = await tx('readonly', s => s.index('kind').getAll(kind)); return all.sort((a, b) => b.used - a.used); }
  catch { return []; }
}
// Salva (o, se è già presente la stessa immagine, aggiorna solo la data d'uso)
export async function saveAsset(kind, blob, w, h, png) {
  try {
    const sha = await hash(blob);
    const list = await listAssets(kind);
    const dup = list.find(a => a.sha === sha);
    if (dup) { await touchAsset(dup.id); return dup.id; }
    const id = kind + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await tx('readwrite', s => s.put({ id, kind, blob, w, h, png, sha, used: Date.now() }));
    for (const old of list.slice(MAX - 1)) await deleteAsset(old.id);
    return id;
  } catch { return null; }
}
export async function touchAsset(id) {
  try { await tx('readwrite', s => { const g = s.get(id); g.onsuccess = () => { if (g.result) s.put({ ...g.result, used: Date.now() }); }; }); } catch {}
}
export async function deleteAsset(id) { try { await tx('readwrite', s => s.delete(id)); } catch {} }
export const storageAvailable = async () => { try { await db(); return true; } catch { return false; } };
