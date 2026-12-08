// localStorage save system: 3 slots per mode, versioned, with export/import.
import { SAVE } from './config.js';

const MODES = ['campus', 'founder'];

function emptyStore() {
  return { version: SAVE.version, character: null, settings: {}, slots: Object.fromEntries(MODES.map((m) => [m, Array(SAVE.slots).fill(null)])) };
}

function migrate(store) {
  if (!store || typeof store !== 'object') return emptyStore();
  const s = { ...emptyStore(), ...store };
  for (const m of MODES) {
    const arr = Array.isArray(s.slots?.[m]) ? s.slots[m] : [];
    s.slots[m] = Array.from({ length: SAVE.slots }, (_, i) => arr[i] ?? null);
  }
  s.version = SAVE.version;
  return s;
}

export function loadStore() {
  try {
    const raw = localStorage.getItem(SAVE.key);
    return migrate(raw ? JSON.parse(raw) : null);
  } catch {
    return emptyStore();
  }
}

function writeStore(store) {
  try {
    localStorage.setItem(SAVE.key, JSON.stringify(store));
    return true;
  } catch {
    return false; // private mode / storage full / blocked
  }
}

export function newCampusSave() {
  return {
    createdAt: Date.now(), savedAt: Date.now(), playSeconds: 0,
    player: null, // filled from map spawn on first load
    stats: { cash: 0, xp: 0, level: 1 },
    discovered: [],
  };
}

export function getSlot(mode, i) { return loadStore().slots[mode]?.[i] ?? null; }

export function setSlot(mode, i, data) {
  const store = loadStore();
  store.slots[mode][i] = { ...data, savedAt: Date.now() };
  return writeStore(store);
}

export function deleteSlot(mode, i) {
  const store = loadStore();
  store.slots[mode][i] = null;
  return writeStore(store);
}

export function exportSaves() {
  const blob = new Blob([JSON.stringify({ game: 'babson-simulator', exportedAt: new Date().toISOString(), ...loadStore() }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `babson-simulator-saves-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importSaves(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  if (data?.game !== 'babson-simulator' || !data.slots) throw new Error('That file is not a Babson Simulator save.');
  const { game, exportedAt, ...store } = data;
  if (!writeStore(migrate(store))) throw new Error('Could not write to browser storage.');
}

export function storageAvailable() {
  try { const k = '__bsim_test'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch { return false; }
}

export function formatPlayTime(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function formatAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}
