// Local storage for your own worlds, the journal and recorded takes.
// Everything stays in this browser on this computer. Export from Journal to back up.

const KEY_WORLDS = 'sonora.myWorlds';
const KEY_JOURNAL = 'sonora.journal';
const KEY_SETTINGS = 'sonora.settings';

const read = (k, d) => {
  try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; }
};
const write = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
};

export const store = {
  myWorlds() { return read(KEY_WORLDS, []); },
  saveWorld(raw) {
    const list = this.myWorlds().filter((w) => w.id !== raw.id);
    list.unshift({ ...raw, savedAt: new Date().toISOString() });
    write(KEY_WORLDS, list.slice(0, 200));
  },
  deleteWorld(id) { write(KEY_WORLDS, this.myWorlds().filter((w) => w.id !== id)); },

  journal() { return read(KEY_JOURNAL, []); },
  addEntry(entry) {
    const list = this.journal();
    list.unshift(entry);
    write(KEY_JOURNAL, list.slice(0, 500));
    return entry;
  },
  updateEntry(id, patch) {
    write(KEY_JOURNAL, this.journal().map((e) => (e.id === id ? { ...e, ...patch } : e)));
  },
  deleteEntry(id) { write(KEY_JOURNAL, this.journal().filter((e) => e.id !== id)); },

  settings() {
    return { setup: 'lab', autopilot: false, simAudio: true, listen: false, ...read(KEY_SETTINGS, {}) };
  },
  saveSettings(patch) {
    const s = { ...this.settings(), ...patch };
    write(KEY_SETTINGS, s);
    return s;
  },
};

// ---- Audio takes in IndexedDB --------------------------------------------

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('sonora', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('takes');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export async function saveTake(id, blob) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('takes', 'readwrite');
    tx.objectStore('takes').put(blob, id);
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
}

export async function loadTake(id) {
  const d = await db();
  return new Promise((res, rej) => {
    const req = d.transaction('takes').objectStore('takes').get(id);
    req.onsuccess = () => res(req.result ?? null);
    req.onerror = () => rej(req.error);
  });
}

export async function deleteTake(id) {
  const d = await db();
  return new Promise((res) => {
    const tx = d.transaction('takes', 'readwrite');
    tx.objectStore('takes').delete(id);
    tx.oncomplete = () => res(true);
  });
}
