// Drives stay in this browser (IndexedDB). Nothing is uploaded.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open("blipscope-drive", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("drives", { keyPath: "id" });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
let db = null;
async function run(mode, fn) {
  db = db || await open();
  return new Promise((ok, no) => { const tx = db.transaction("drives", mode), q = fn(tx.objectStore("drives")); tx.oncomplete = () => ok(q && q.result); tx.onerror = tx.onabort = () => no(tx.error); });
}
export const all = async () => (await run("readonly", s => s.getAll())).sort((a, b) => b.start - a.start);
export const put = d => run("readwrite", s => s.put(d));
export const remove = id => run("readwrite", s => s.delete(id));

export const prefs = {
  get(k, d) { try { const v = localStorage.getItem("bsd." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("bsd." + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
};
