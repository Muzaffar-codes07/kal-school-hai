// Browser storage holds only the fictional replay plan, a few settings and the parent's own
// ticks and reminders. It can be blocked, so every access is guarded: the page still works,
// it just won't remember.
export const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not remembered */ } },
};

// An object read back from storage, or {} if it was cleared or edited into something else.
export const storedMap = key => { const v = store.get(key); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
