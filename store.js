/* store.js — baza de date locală (IndexedDB) pentru Herbarul meu.
   Imită exact bucățile din API-ul vechi (db.collection(...).doc(...).set/update/delete/get,
   onSnapshot, assets.upload/delete), ca restul aplicației să rămână aproape neschimbat. */
(() => {
  const DB_NAME = 'herbarul', DB_VER = 1;

  // Deschide baza. "upgradeneeded" rulează o singură dată (sau la schimbarea versiunii)
  // și creează cele două "tabele": plants (fișe) și photos (pozele ca blob-uri).
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('plants')) d.createObjectStore('plants');
      if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const dbp = open();

  // Rulează o operație într-o tranzacție și întoarce rezultatul ca Promise.
  async function tx(store, mode, fn) {
    const d = await dbp;
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Tranzacție anulată'));
    });
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const clone = o => JSON.parse(JSON.stringify(o));

  /* ---------- fișe ---------- */
  const listeners = new Set();
  async function allPlants() {
    const d = await dbp;
    return new Promise((res, rej) => {
      const out = [], t = d.transaction('plants', 'readonly');
      const c = t.objectStore('plants').openCursor();
      c.onsuccess = () => { const cur = c.result; if (cur) { out.push({ id: cur.key, data: cur.value }); cur.continue(); } };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
    });
  }
  // După orice modificare anunțăm toți "ascultătorii" (echivalentul onSnapshot).
  async function notify() {
    const rows = await allPlants();
    const snap = { docs: rows.map(r => ({ id: r.id, data: () => clone(r.data) })), metadata: { fromCache: false } };
    for (const cb of listeners) { try { cb(snap); } catch (e) { console.error(e); } }
  }

  function doc(id) {
    id = id || newId();
    return {
      id,
      async get() {
        const v = await tx('plants', 'readonly', s => s.get(id));
        return { exists: v !== undefined, data: () => clone(v) };
      },
      async set(data) { await tx('plants', 'readwrite', s => s.put(clone(data), id)); notify(); },
      async update(part) {
        const d = await dbp;
        await new Promise((res, rej) => {
          const t = d.transaction('plants', 'readwrite'), s = t.objectStore('plants');
          const g = s.get(id);
          g.onsuccess = () => {
            if (g.result === undefined) { t.abort(); return; }
            s.put({ ...g.result, ...clone(part) }, id);
          };
          t.oncomplete = res;
          t.onabort = () => rej(new Error('Planta nu mai există.'));
          t.onerror = () => rej(t.error);
        });
        notify();
      },
      async delete() { await tx('plants', 'readwrite', s => s.delete(id)); notify(); }
    };
  }

  window.localDB = {
    collection: () => ({
      doc,
      onSnapshot(cb, onErr) {
        listeners.add(cb);
        notify().catch(e => onErr && onErr(e));
        return () => listeners.delete(cb);
      }
    }),
    allPlants, notify
  };

  /* ---------- poze ---------- */
  // Pozele stau ca Blob în IndexedDB. Pentru <img> facem "object URL"-uri, ținute în memorie.
  const urls = new Map();
  window.localAssets = {
    async upload(blob) {
      const id = newId();
      await tx('photos', 'readwrite', s => s.put(blob, id));
      urls.set(id, URL.createObjectURL(blob));
      return { id };
    },
    async delete(id) {
      await tx('photos', 'readwrite', s => s.delete(id));
      const u = urls.get(id); if (u) URL.revokeObjectURL(u); urls.delete(id);
    },
    get: id => tx('photos', 'readonly', s => s.get(id)),
    async put(id, blob) { await tx('photos', 'readwrite', s => s.put(blob, id)); urls.set(id, URL.createObjectURL(blob)); },
    url: id => urls.get(id) || '',
    // La pornire încărcăm toate pozele o dată, ca listele să le poată afișa imediat.
    async preloadAll() {
      const d = await dbp;
      await new Promise((res, rej) => {
        const t = d.transaction('photos', 'readonly');
        const c = t.objectStore('photos').openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur) { if (!urls.has(cur.key)) urls.set(cur.key, URL.createObjectURL(cur.value)); cur.continue(); } };
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
    }
  };
})();
