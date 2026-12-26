// chrome-mock.js — a zero-dependency, in-memory fake of the subset of the
// chrome.* extension API that background.js touches.
//
// Why this exists: background.js is a Manifest V3 service worker. It has no
// exports — it registers chrome.* listeners at import time and keeps all state
// in a module-level variable persisted to chrome.storage.local. To test it
// WITHOUT changing the source, we:
//   1. install a fake `globalThis.chrome` before importing background.js,
//   2. import a FRESH copy of background.js per test (cache-busted URL) so its
//      module-level state does not leak between tests,
//   3. drive it the way Chrome would — by invoking the captured listeners
//      (onMessage, tabs.onCreated, ...) and inspecting recorded side effects.
//
// Everything here is plain Node (node:test + node:assert). No npm install.

let importSeq = 0;

// Ensure crypto.randomUUID exists (Node 19+ has it globally; guard just in case).
if (!globalThis.crypto || typeof globalThis.crypto.randomUUID !== 'function') {
  const { webcrypto } = await import('node:crypto');
  globalThis.crypto = webcrypto;
}

/**
 * Build and install a fake chrome API onto globalThis.
 * Returns a handle with the listeners that background.js registered, the
 * storage backing object, and a record of side-effecting calls for assertions.
 */
export function installChrome({ liveTabs = [] } = {}) {
  const listeners = {
    onMessage:        [],
    onInstalled:      [],
    onStartup:        [],
    command:          [],
    actionClicked:    [],
    tabsOnCreated:    [],
    tabsOnUpdated:    [],
    tabsOnRemoved:    [],
    tabsOnMoved:      [],
    tabsOnAttached:   [],
    tabsOnActivated:  [],
    storageChanged:   [],
    sessionChanged:   [],
    windowsOnFocusChanged: [],
    windowsOnRemoved: [],
  };

  // chrome.storage.local backing store.
  const store = {};
  // chrome.storage.session backing store (+ write log for assertions).
  const session = {};
  const sessionSets = [];

  // Recorded side effects so tests can assert "did it close the right tab?".
  const calls = {
    tabsCreate:    [],
    tabsRemove:    [],
    tabsUpdate:    [],
    tabsMove:      [],
    tabsDiscard:   [],
    windowsCreate: [],
    windowsUpdate: [],
    windowsGet:    [],
    windowsGetAll: [],
    executeScript: [],
    historyDelete: [],
    tabsSendMessage: [],
    badgeText:     [],
    badgeColor:    [],
    badgeTitle:    [],
    storageSet:    [],
  };

  // Per-window state persisted by windows.update ({state, focused}); a window is
  // "known" if it has a state entry or any open tab.
  const winState = new Map();
  // Seedable results for chrome.history.search / chrome.bookmarks.search.
  const seeds = { history: [], bookmarks: [] };

  // A mutable view of "what Chrome thinks is open right now" — used by
  // chrome.tabs.query and chrome.tabs.get. Tests can pass initial liveTabs.
  let nextTabId = 9000;
  let nextWinId = 500;
  const openTabs = new Map(); // tabId -> tab object
  for (const t of liveTabs) openTabs.set(t.id, { windowId: 1, ...t });

  const addListener = (arr) => (cb) => arr.push(cb);

  const chrome = {
    storage: {
      local: {
        async get(key) {
          if (key == null) return { ...store };
          if (typeof key === 'string') {
            return key in store ? { [key]: store[key] } : {};
          }
          if (Array.isArray(key)) {
            const out = {};
            for (const k of key) if (k in store) out[k] = store[k];
            return out;
          }
          // object form: defaults
          const out = { ...key };
          for (const k of Object.keys(key)) if (k in store) out[k] = store[k];
          return out;
        },
        async set(obj) {
          calls.storageSet.push(Object.keys(obj));
          if (handle.failNextSets > 0) { handle.failNextSets--; throw new Error('QUOTA_BYTES quota exceeded'); }
          // Deep-clone on the way in to mimic the structured-clone Chrome does,
          // so tests can't accidentally hold a live reference to internal state.
          for (const [k, v] of Object.entries(obj)) {
            store[k] = JSON.parse(JSON.stringify(v));
          }
        },
        async remove(keys) {
          for (const k of [].concat(keys)) delete store[k];
        },
      },
      session: {
        async get(key) { return key in session ? { [key]: session[key] } : {}; },
        async set(obj) {
          sessionSets.push(JSON.parse(JSON.stringify(obj)));
          for (const [k, v] of Object.entries(obj)) session[k] = JSON.parse(JSON.stringify(v));
        },
        setAccessLevel() { return Promise.resolve(); },
        onChanged: { addListener: addListener(listeners.sessionChanged) },
      },
      onChanged: { addListener: addListener(listeners.storageChanged) },
    },

    tabs: {
      async query(_q = {}) {
        // Minimal: return everything we consider open. With windowId, filter to
        // that window (and with active, to its active tab). Without windowId,
        // `active` keeps its legacy "first tab" behaviour.
        let all = [...openTabs.values()];
        if (_q.windowId != null) {
          all = all.filter(t => t.windowId === _q.windowId);
          if (_q.active) all = all.filter(t => t.active);
          return all;
        }
        if (_q.active) return all.slice(0, 1);
        return all;
      },
      async get(id) {
        if (!openTabs.has(id)) throw new Error(`No tab ${id}`);
        return openTabs.get(id);
      },
      async create(props) {
        const id = nextTabId++;
        const tab = { id, windowId: props.windowId ?? 1, active: false, ...props };
        // create({url: [...]}) is not used for tabs; that's windows.create.
        if (tab.active) for (const t of openTabs.values()) if (t.windowId === tab.windowId) t.active = false;
        openTabs.set(id, tab);
        calls.tabsCreate.push({ id, ...props });
        return tab;
      },
      async update(id, props) {
        calls.tabsUpdate.push({ id, props });
        if (props.active && openTabs.has(id)) {
          const w = openTabs.get(id).windowId;
          for (const t of openTabs.values()) if (t.windowId === w) t.active = false;
        }
        if (openTabs.has(id)) Object.assign(openTabs.get(id), props);
        return openTabs.get(id) || { id, ...props };
      },
      async remove(ids) {
        const arr = [].concat(ids);
        calls.tabsRemove.push(arr);
        for (const id of arr) openTabs.delete(id);
      },
      async move(ids, moveProps) {
        const arr = [].concat(ids);
        calls.tabsMove.push({ ids: arr, ...moveProps });
        for (const id of arr) {
          const t = openTabs.get(id);
          if (t && moveProps.windowId != null) t.windowId = moveProps.windowId;
        }
        return arr.map(id => openTabs.get(id)).filter(Boolean);
      },
      async sendMessage(id, msg) {
        calls.tabsSendMessage.push({ id, msg });
      },
      async discard(id) {
        calls.tabsDiscard.push(id);
        const t = openTabs.get(id);
        if (t) t.discarded = true;
        return t;
      },
      onCreated:   { addListener: addListener(listeners.tabsOnCreated) },
      onUpdated:   { addListener: addListener(listeners.tabsOnUpdated) },
      onRemoved:   { addListener: addListener(listeners.tabsOnRemoved) },
      onMoved:     { addListener: addListener(listeners.tabsOnMoved) },
      onAttached:  { addListener: addListener(listeners.tabsOnAttached) },
      onActivated: { addListener: addListener(listeners.tabsOnActivated) },
    },

    windows: {
      async create(props) {
        const id = nextWinId++;
        calls.windowsCreate.push(props);
        winState.set(id, { state: 'normal', focused: !!props.focused });
        // create({tabId}) moves that existing tab into the new window.
        if (props.tabId != null) {
          const t = openTabs.get(props.tabId);
          if (!t) throw new Error(`No tab ${props.tabId}`);
          t.windowId = id;
          return { id, tabs: [t] };
        }
        // Mirror Chrome: if url is an array, return that many tabs.
        const urls = Array.isArray(props.url) ? props.url : (props.url ? [props.url] : []);
        const tabs = urls.map((u) => {
          const tid = nextTabId++;
          const tab = { id: tid, windowId: id, url: u };
          openTabs.set(tid, tab);
          return tab;
        });
        return { id, tabs };
      },
      async update(id, props) {
        calls.windowsUpdate.push({ id, props });
        const st = winState.get(id) || { state: 'normal', focused: false };
        if (props.state != null)   st.state   = props.state;
        if (props.focused != null) st.focused = props.focused;
        winState.set(id, st);
        return { id, ...props };
      },
      async get(id) {
        calls.windowsGet.push(id);
        // Fixture window ids (< 500) are always known; ids in the mock-created range
        // (>= 500) exist only while they have state or an open tab.
        const known = id < 500 || winState.has(id) || [...openTabs.values()].some(t => t.windowId === id);
        if (!known) throw new Error(`No window with id: ${id}`);
        return { id, left: 0, top: 0, width: 1280, height: 800, state: winState.get(id)?.state ?? 'normal' };
      },
      async getAll(opts = {}) {
        calls.windowsGetAll.push(opts);
        // Group currently-open tabs by their windowId into normal windows.
        const byWin = new Map();
        for (const t of openTabs.values()) {
          if (!byWin.has(t.windowId)) byWin.set(t.windowId, []);
          byWin.get(t.windowId).push(t);
        }
        return [...byWin.entries()].map(([id, tabs]) => ({
          id, type: 'normal',
          state: winState.get(id)?.state ?? 'normal',
          tabs: opts.populate ? tabs : undefined,
        }));
      },
      onFocusChanged: { addListener: addListener(listeners.windowsOnFocusChanged) },
      onRemoved:      { addListener: addListener(listeners.windowsOnRemoved) },
    },

    runtime: {
      onMessage:   { addListener: addListener(listeners.onMessage) },
      onInstalled: { addListener: addListener(listeners.onInstalled) },
      onStartup:   { addListener: addListener(listeners.onStartup) },
      getURL: (p) => `chrome-extension://test-id/${p}`,
      getManifest: () => ({ version: '0.2.0', name: 'Tabosaurus' }),
    },

    commands: { onCommand: { addListener: addListener(listeners.command) } },
    action: {
      onClicked:              { addListener: addListener(listeners.actionClicked) },
      async setBadgeText(o)         { calls.badgeText.push(o); },
      async setTitle(o)             { calls.badgeTitle.push(o); },
      async setBadgeBackgroundColor(o) { calls.badgeColor.push(o); },
      async setBadgeTextColor()     {},
    },
    sidePanel: { async setPanelBehavior() {} },
    scripting: {
      async executeScript(opts) { calls.executeScript.push(opts); return []; },
    },
    history: {
      async search() { return seeds.history.map(x => ({ ...x })); },
      async deleteUrl(o) { calls.historyDelete.push(o); },
    },
    bookmarks: { async search() { return seeds.bookmarks.map(x => ({ ...x })); } },
  };

  globalThis.chrome = chrome;

  const handle = {
    failNextSets: 0, // opt-in: the next N storage.local.set calls reject
    chrome,
    listeners,
    store,
    session,
    sessionSets,
    calls,
    openTabs,
    winState,
    seeds,
    // Helpers for tests:
    // Simulate the user closing a window: drop its state and tabs, fire onRemoved.
    async closeWindow(id) {
      winState.delete(id);
      for (const [tid, t] of [...openTabs]) if (t.windowId === id) openTabs.delete(tid);
      for (const cb of listeners.windowsOnRemoved) await cb(id);
    },
    addOpenTab(tab) { const t = { windowId: 1, ...tab }; openTabs.set(t.id, t); return t; },
  };
  return handle;
}

/**
 * Import a fresh copy of background.js (bypassing the ESM module cache so
 * module-level `state` is reset per test). Must be called AFTER installChrome.
 */
export async function importBackground() {
  const url = new URL('../background.js', import.meta.url);
  url.searchParams.set('t', String(importSeq++));
  await import(url.href);
}

/**
 * Send a message to the background's onMessage handler and resolve with the
 * value it passes to sendResponse. Mirrors chrome.runtime.sendMessage.
 */
export function send(mock, msg, sender = { id: 'test', url: 'chrome-extension://test-id/dashboard/dashboard.html' }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const sendResponse = (resp) => { if (!settled) { settled = true; resolve(resp); } };
    const handlers = mock.listeners.onMessage;
    if (!handlers.length) return reject(new Error('No onMessage handler registered'));
    // background.js registers exactly one handler.
    try { handlers[0](msg, sender, sendResponse); }
    catch (e) { reject(e); }
    // Safety: fail loudly if the handler never responds.
    setTimeout(() => { if (!settled) reject(new Error(`No response for message: ${msg.type}`)); }, 2000).unref?.();
  });
}

/** Convenience: fetch the live background state via the getState message. */
export async function getState(mock) {
  const r = await send(mock, { type: 'getState' });
  return r.state;
}

/**
 * Boot the background with an optional pre-seeded state fixture, and ensure
 * state is loaded (via a getState round-trip — this path does NOT run
 * syncLiveTabs, so fixture liveTabId values are preserved).
 */
export async function boot({ fixture = null, liveTabs = [] } = {}) {
  const mock = installChrome({ liveTabs });
  if (fixture) mock.store.tabosaurusState = JSON.parse(JSON.stringify(fixture));
  await importBackground();
  await getState(mock); // force loadState()
  return mock;
}

/** Fire all registered listeners for a given Chrome tab event. */
export async function fire(mock, event, ...args) {
  const map = {
    onCreated: 'tabsOnCreated', onUpdated: 'tabsOnUpdated', onRemoved: 'tabsOnRemoved',
    onMoved: 'tabsOnMoved', onAttached: 'tabsOnAttached', onActivated: 'tabsOnActivated',
    onFocusChanged: 'windowsOnFocusChanged', windowRemoved: 'windowsOnRemoved',
    command: 'command', onStartup: 'onStartup', onInstalled: 'onInstalled',
  };
  const key = map[event];
  if (!key) throw new Error(`Unknown event ${event}`);
  for (const cb of mock.listeners[key]) await cb(...args);
}
