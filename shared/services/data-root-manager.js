// Shared Data Root Manager
// Implements the directory contract from DATA_ROOT_MANAGER_SPEC.md.
//
// Browser context: the "root" is a FileSystemDirectoryHandle persisted in
// IndexedDB (via shared/services/storage.js). All app data lives under
// <root>/<appId>/ with standard subfolders bootstrapped on demand.

import {
  loadHandle,
  saveHandle,
  loadHandleOrigin,
  getCurrentOrigin,
  queryPermissionWithin,
} from './storage.js';
import { serverRoot, serverRootStatus } from './server-data-root.js';
import { browserRoot } from './browser-data-root.js';
import { browserStorageFallbackEnabled } from './distribution.js';

export const REGISTRY_FILENAME = 'data-root.json';
export const REGISTRY_VERSION = 1;
export const STANDARD_SUBFOLDERS = ['config', 'projects', 'runs', 'exports', 'cache', 'logs'];

const APP_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

// ── Server data root ────────────────────────────────────────────────────────
// A second kind of root: the folder serve.py already owns, reached over
// `/__data/*`. It is the only one a browser without the File System Access API
// can use (the Quest, any Android browser), and on a machine that can pick a
// folder it is the way to share ONE data root between devices instead of a
// copy per browser. The preference is per origin, in localStorage, because it
// decides where everything else is read from.
const MODE_KEY = 'devtools-hub-data-root-mode';
let serverRootHandle = null;
let serverProbe = null;

export function folderPickerSupported() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

function storedMode() {
  try {
    const stored = localStorage.getItem(MODE_KEY);
    if (stored === 'server' || stored === 'folder') return stored;
  } catch { /* private mode */ }
  return null;
}

/**
 * Which root applies, given what is known about this browser. Pure, so the
 * rule can be tested without a browser.
 *
 * An explicit choice always wins. Without one, a folder picked here is used;
 * a browser with nothing picked takes the server's root when there is one.
 * "Has a folder picker" is NOT the test: the picker only exists in a secure
 * context, so the same headset has none over plain http (and landed on the
 * server root) but grows one over https or `adb reverse` localhost — where it
 * then sat on "no folder picked" with the shared data one request away.
 */
export function chooseDataRootMode({ stored = null, pickerSupported = false, hasPickedFolder = false, serverAvailable = false } = {}) {
  if (stored === 'server' || stored === 'folder') return stored;
  if (!pickerSupported) return 'server';
  if (hasPickedFolder) return 'folder';
  return serverAvailable ? 'server' : 'folder';
}

/**
 * 'server' | 'folder' — the stored choice, or a synchronous guess when there
 * is none. The guess cannot see a picked folder or the server, so anything
 * that acts on the mode should await resolveDataRootMode() instead.
 */
export function getDataRootMode() {
  return storedMode() || (folderPickerSupported() ? 'folder' : 'server');
}

/** 'server' | 'folder' — the root this browser is actually using. */
export async function resolveDataRootMode() {
  const stored = storedMode();
  const pickerSupported = folderPickerSupported();
  if (stored || !pickerSupported) return chooseDataRootMode({ stored, pickerSupported });
  let hasPickedFolder;
  try {
    hasPickedFolder = !!(await loadHandle());
  } catch {
    // Unknown is treated as "picked": never move a browser onto another root
    // because its own could not be read this once.
    hasPickedFolder = true;
  }
  const serverAvailable = !hasPickedFolder && !!(await getServerRoot());
  return chooseDataRootMode({ stored, pickerSupported, hasPickedFolder, serverAvailable });
}

export function setDataRootMode(mode) {
  if (mode !== 'server' && mode !== 'folder') throw new Error(`Unknown data root mode: ${mode}`);
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* private mode */ }
  serverRootHandle = null;
}

/** The server's data root, or null when this hub is not served by serve.py. */
export async function getServerRoot({ refresh = false } = {}) {
  if (refresh) { serverProbe = null; serverRootHandle = null; }
  if (!serverProbe) serverProbe = serverRootStatus();
  const status = await serverProbe;
  if (!status) return null;
  if (!serverRootHandle) serverRootHandle = serverRoot(status.root || 'data root');
  return serverRootHandle;
}

/** Details for the Settings UI: is the server root there, and what is it? */
export async function getServerRootStatus({ refresh = false } = {}) {
  if (refresh) serverProbe = null;
  if (!serverProbe) serverProbe = serverRootStatus();
  return serverProbe;
}

// ── Browser storage ─────────────────────────────────────────────────────────
// On the public site a visitor who has NEVER picked a folder saves into the
// browser's own storage, so no app has to stop and ask for one. Only "never
// picked" qualifies: a folder whose permission lapsed on this page load stays
// the root (and reads as needs-permission), so work never splits silently
// between the folder and the browser.
async function browserFallback() {
  if (!browserStorageFallbackEnabled()) return null;
  return browserRoot();
}

function validateAppId(appId) {
  if (typeof appId !== 'string' || !APP_ID_RE.test(appId)) {
    throw new Error(`Invalid appId: ${appId}. Must match ${APP_ID_RE}`);
  }
}

function nowIso() {
  return new Date().toISOString();
}

/** @returns {Promise<FileSystemDirectoryHandle|null>} */
export async function getRoot() {
  if ((await resolveDataRootMode()) === 'server') {
    const root = await getServerRoot();
    if (root) return root;
    // Fall through: a hub served by a plain static server has no data root of
    // its own, so a picked folder (if any) is still better than nothing.
  }
  const handle = await loadHandle();
  if (!handle) return browserFallback();
  try {
    const perm = await queryPermissionWithin(handle);
    if (perm !== 'granted') return null;
    return handle;
  } catch {
    return null;
  }
}

/**
 * Inspect the saved root handle without prompting. Lets apps tell the
 * difference between "no root configured" and "root configured but the
 * browser dropped the permission on this page load" — the latter is
 * fixable with one user-gesture click.
 *
 * The returned object also carries `savedOrigin` and `currentOrigin` so
 * apps can surface a hint when the user is on a different origin than the
 * one that picked the directory (per-origin IDB scoping makes the handle
 * invisible across origins). `originMismatch` is set when both origins
 * are known and differ.
 *
 * @returns {Promise<
 *   {status:'none', error?:string, savedOrigin?:null, currentOrigin?:string|null}
 *   | {status:'needs-permission', name:string, savedOrigin:string|null, currentOrigin:string|null, originMismatch:boolean}
 *   | {status:'ready', handle:FileSystemDirectoryHandle, name:string, savedOrigin:string|null, currentOrigin:string|null, originMismatch:boolean}
 * >}
 */
export async function getRootStatus() {
  const currentOrigin = getCurrentOrigin();
  if ((await resolveDataRootMode()) === 'server') {
    const root = await getServerRoot();
    if (root) {
      return { status: 'ready', handle: root, name: root.name, server: true,
        savedOrigin: currentOrigin, currentOrigin, originMismatch: false };
    }
  }
  let handle;
  try {
    handle = await loadHandle();
  } catch (e) {
    console.error('[data-root-manager] getRootStatus loadHandle failed:', e);
    return { status: 'none', error: (e && e.message) || String(e), currentOrigin };
  }
  if (!handle) {
    const browser = await browserFallback();
    if (browser) {
      return { status: 'ready', handle: browser, name: browser.name, browser: true,
        savedOrigin: currentOrigin, currentOrigin, originMismatch: false };
    }
    return { status: 'none', currentOrigin };
  }
  let savedOrigin = null;
  try {
    savedOrigin = await loadHandleOrigin();
  } catch (e) {
    console.warn('[data-root-manager] getRootStatus loadHandleOrigin failed:', e);
  }
  const originMismatch = !!(savedOrigin && currentOrigin && savedOrigin !== currentOrigin);
  if (originMismatch) {
    console.warn(
      `[data-root-manager] handle was saved on ${savedOrigin}; current page is ${currentOrigin}. ` +
      `Per-origin IDB scoping means handles do not cross origins.`
    );
  }
  try {
    const perm = await queryPermissionWithin(handle);
    if (perm === 'granted') {
      return { status: 'ready', handle, name: handle.name, savedOrigin, currentOrigin, originMismatch };
    }
    return { status: 'needs-permission', name: handle.name, savedOrigin, currentOrigin, originMismatch };
  } catch (e) {
    console.error('[data-root-manager] getRootStatus queryPermission failed:', e);
    return { status: 'none', error: (e && e.message) || String(e), savedOrigin, currentOrigin };
  }
}

/**
 * Prompt the user to pick a directory, save it as the global root, and
 * ensure the registry file exists.
 * Private Hub apps should use connectRoot() so they cannot change the shared
 * root. A Settings page or an explicitly marked standalone/public distribution
 * may call this from a direct user gesture.
 */
export async function setRoot() {
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  await saveHandle(handle);
  await ensureRegistry(handle);
  return handle;
}

/**
 * Non-interactive root access for individual apps. Returns the existing
 * root handle if one is configured and permission is granted, otherwise null.
 * Unlike setRoot(), this never opens a directory picker — if null is returned
 * the app should direct the user to Settings → Data Root.
 * @returns {Promise<FileSystemDirectoryHandle|null>}
 */
export async function connectRoot() {
  if ((await resolveDataRootMode()) === 'server') {
    const root = await getServerRoot();
    if (root) {
      await ensureRegistry(root);
      return root;
    }
  }
  let handle;
  try {
    handle = await loadHandle();
  } catch (e) {
    console.error('[data-root-manager] loadHandle failed:', e);
    return null;
  }
  if (!handle) {
    const browser = await browserFallback();
    if (browser) await ensureRegistry(browser);
    return browser;
  }
  try {
    // From a click: wait briefly, so the click still counts when we have to ask.
    let perm = await queryPermissionWithin(handle, { ms: 1000 });
    if (perm === 'prompt') {
      perm = await handle.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') return null;
    await ensureRegistry(handle);
    return handle;
  } catch (e) {
    console.error('[data-root-manager] connectRoot permission/registry step failed:', e);
    return null;
  }
}

/**
 * An app's own "choose a folder" button. In the private hub the root is shared
 * and set in Settings, so this is connectRoot(): it never opens a picker. On the
 * public site, where a visitor may be saving into browser storage, it opens the
 * system folder picker (it must be called from a click) and the folder becomes
 * the root from then on. Work already in browser storage stays there.
 * @returns {Promise<FileSystemDirectoryHandle|null>} null when cancelled.
 */
export async function pickDataFolder() {
  if (browserStorageFallbackEnabled() && folderPickerSupported()) {
    try {
      return await setRoot();
    } catch (e) {
      if (e?.name === 'AbortError') return null;
      throw e;
    }
  }
  return connectRoot();
}

/**
 * Ensure the root handle is usable and the registry file exists/valid.
 * Returns the root handle, or throws if no root is set.
 */
export async function ensureRoot() {
  const root = await getRoot();
  if (!root) throw new Error('No data root is set. Open Settings → Data Root to pick one.');
  await ensureRegistry(root);
  return root;
}

// Every read-modify-write of data-root.json runs under one lock. Without it,
// a burst of first calls on a fresh data root (an app's parallel loads, plus
// another app's ensureAppNamespace) each found the registry missing or
// without their entry and wrote their own copy: a default registry could wipe
// apps another call had just added, and the writers shared one temp file that
// any of them might delete mid-write ("Failed to create swap file"). Web
// Locks cover every tab of this origin; the promise chain is the fallback
// (node tests, older browsers). Nothing inside the lock takes it again.
const REGISTRY_LOCK = 'devtools-hub-data-root-registry';
let registryChain = Promise.resolve();
function withRegistryLock(fn) {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
  if (locks?.request) return locks.request(REGISTRY_LOCK, () => fn());
  const run = registryChain.then(() => fn());
  registryChain = run.catch(() => {});
  return run;
}

function ensureRegistry(root) {
  return withRegistryLock(() => ensureRegistryNow(root));
}

async function ensureRegistryNow(root) {
  try {
    await root.getFileHandle(REGISTRY_FILENAME);
    const reg = await readRegistry(root);
    if (!reg || typeof reg !== 'object' || reg.version !== REGISTRY_VERSION) {
      await writeRegistryAtomic(root, defaultRegistry());
    }
  } catch (err) {
    if (err && (err.name === 'NotFoundError' || err instanceof SyntaxError)) {
      console.warn('[data-root-manager] Registry missing or corrupted, recreating:', err.message);
      await writeRegistryAtomic(root, defaultRegistry());
    } else {
      throw err;
    }
  }
}

function defaultRegistry() {
  const ts = nowIso();
  return {
    version: REGISTRY_VERSION,
    createdAt: ts,
    updatedAt: ts,
    suite: { name: 'TechBot App Suite' },
    apps: {},
  };
}

/** @param {FileSystemDirectoryHandle} [rootArg] */
export async function readRegistry(rootArg) {
  const root = rootArg || await ensureRoot();
  const fileHandle = await root.getFileHandle(REGISTRY_FILENAME, { create: false });
  const file = await fileHandle.getFile();
  const text = await file.text();
  if (!text.trim()) return defaultRegistry();
  return JSON.parse(text);
}

/**
 * Atomic-ish write: write to a temp file, then overwrite the target.
 * File System Access API has no atomic rename, but writing to a sibling
 * temp file first bounds corruption risk to the swap step.
 */
async function writeRegistryAtomic(root, registry) {
  registry.updatedAt = nowIso();
  const text = JSON.stringify(registry, null, 2);
  const tmpName = `${REGISTRY_FILENAME}.tmp`;

  const tmp = await root.getFileHandle(tmpName, { create: true });
  let w = await tmp.createWritable();
  await w.write(text);
  await w.close();

  const target = await root.getFileHandle(REGISTRY_FILENAME, { create: true });
  w = await target.createWritable();
  await w.write(text);
  await w.close();

  try {
    await root.removeEntry(tmpName);
  } catch { /* best-effort cleanup */ }
}

/**
 * Read-modify-write helper. `mutator(registry)` may return a new registry
 * or mutate in place; either way the result is persisted — but only when it
 * actually changed. ensureAppNamespace runs on every read path (listing runs,
 * loading a project), so an unconditional write turned a burst of parallel
 * reads into a burst of parallel writes on this one file, which Chrome
 * refuses ("Failed to create swap file") and which risks a torn registry.
 */
export async function updateRegistry(mutator) {
  const root = await ensureRoot();
  return withRegistryLock(async () => {
    const reg = await readRegistry(root);
    const before = JSON.stringify(reg);
    const next = (await mutator(reg)) || reg;
    if (JSON.stringify(next) === before) return next;
    await writeRegistryAtomic(root, next);
    return next;
  });
}

/**
 * Ensure <root>/<appId>/ and all STANDARD_SUBFOLDERS exist, and that the
 * registry has an entry for the app. Returns the app directory handle.
 */
export async function ensureAppNamespace(appId) {
  validateAppId(appId);
  const root = await ensureRoot();
  const appHandle = await root.getDirectoryHandle(appId, { create: true });
  for (const sub of STANDARD_SUBFOLDERS) {
    await appHandle.getDirectoryHandle(sub, { create: true });
  }
  await updateRegistry((reg) => {
    reg.apps = reg.apps || {};
    if (!reg.apps[appId]) {
      reg.apps[appId] = {
        appId,
        path: appId,
        initializedAt: nowIso(),
        migration: { status: 'not-started', lastRunAt: null },
      };
    }
  });
  return appHandle;
}

/**
 * Returns the logical path map for an app. Paths are relative strings
 * (e.g. 'html-viewer/config'), since browsers can't expose absolute paths.
 * Use StorageAdapter.resolve() to get live directory handles.
 */
export function getAppPaths(appId) {
  validateAppId(appId);
  const base = appId;
  const out = { base };
  for (const sub of STANDARD_SUBFOLDERS) {
    out[sub] = `${base}/${sub}`;
  }
  out.migration = `${base}/migration`;
  return out;
}

/** Convenience: registry status for a single app (or null if not registered). */
export async function getAppRegistryEntry(appId) {
  validateAppId(appId);
  try {
    const reg = await readRegistry();
    return (reg.apps && reg.apps[appId]) || null;
  } catch {
    return null;
  }
}
