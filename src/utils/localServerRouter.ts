export type LocalServerConnectionState = 'unconfigured' | 'checking' | 'online' | 'offline';

export interface LocalServerStatusSnapshot {
  configuredUrl: string;
  status: LocalServerConnectionState;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export const LOCAL_SERVER_URL_STORAGE_KEY = 'polycables_local_server_url';
export const DEFAULT_LOCAL_SERVER_TIMEOUT_MS = 2500;
const FAST_OFFLINE_COOLDOWN_MS = 6000;

let statusSnapshot: LocalServerStatusSnapshot = {
  configuredUrl: '',
  status: 'unconfigured',
  latencyMs: null,
  lastCheckedAt: null,
  lastError: null
};

let lastOfflineFailureAt = 0;
let monitorIntervalId: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(snap: LocalServerStatusSnapshot) => void>();

export function validateAndNormalizeLocalServerUrl(raw: string): {
  valid: boolean;
  normalized: string;
  error: string | null;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '', error: null };
  }

  // Reject dangerous schemes immediately before auto-prefixing
  if (/^(javascript|data|vbscript|file|ftp|ws|wss):/i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'Only http:// or https:// Local Server URLs are allowed.'
    };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: '',
        error: 'Only http:// or https:// protocols are supported.'
      };
    }
    if (parsed.username || parsed.password) {
      return {
        valid: false,
        normalized: '',
        error: 'Embedded credentials are not allowed in Local Server URL.'
      };
    }
    if (!parsed.hostname || /\s/.test(parsed.hostname)) {
      return {
        valid: false,
        normalized: '',
        error: 'Enter a valid IP address or hostname (e.g. http://192.168.1.100:3000).'
      };
    }
    if (parsed.port) {
      const p = Number(parsed.port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) {
        return {
          valid: false,
          normalized: '',
          error: 'Port number must be between 1 and 65535.'
        };
      }
    }
    return {
      valid: true,
      normalized: parsed.origin,
      error: null
    };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Invalid URL format. Example: http://192.168.1.100:3000'
    };
  }
}

function readStoredLocalServerUrl(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    const raw = localStorage.getItem(LOCAL_SERVER_URL_STORAGE_KEY) || '';
    const v = validateAndNormalizeLocalServerUrl(raw);
    return v.valid ? v.normalized : '';
  } catch {
    return '';
  }
}

// Initialize snapshot synchronously on module load
(() => {
  const initialUrl = readStoredLocalServerUrl();
  statusSnapshot = {
    configuredUrl: initialUrl,
    status: initialUrl ? 'checking' : 'unconfigured',
    latencyMs: null,
    lastCheckedAt: null,
    lastError: null
  };
})();

function notifyListeners() {
  const copy = { ...statusSnapshot };
  listeners.forEach((cb) => {
    try {
      cb(copy);
    } catch {}
  });
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('polycables_local_server_status', { detail: copy }));
    }
  } catch {}
}

export function getConfiguredLocalServerUrl(): string {
  const stored = readStoredLocalServerUrl();
  if (stored !== statusSnapshot.configuredUrl) {
    statusSnapshot = {
      ...statusSnapshot,
      configuredUrl: stored,
      status: stored ? (statusSnapshot.status === 'unconfigured' ? 'checking' : statusSnapshot.status) : 'unconfigured'
    };
  }
  return stored;
}

export function getLocalServerStatusSnapshot(): LocalServerStatusSnapshot {
  const url = getConfiguredLocalServerUrl();
  if (!url && statusSnapshot.status !== 'unconfigured') {
    statusSnapshot = {
      configuredUrl: '',
      status: 'unconfigured',
      latencyMs: null,
      lastCheckedAt: null,
      lastError: null
    };
  }
  return { ...statusSnapshot };
}

export function subscribeLocalServerStatus(
  cb: (snap: LocalServerStatusSnapshot) => void
): () => void {
  listeners.add(cb);
  try {
    cb(getLocalServerStatusSnapshot());
  } catch {}
  return () => {
    listeners.delete(cb);
  };
}

export function recordLocalServerReachable(latencyMs?: number) {
  const url = getConfiguredLocalServerUrl();
  if (!url) return;
  lastOfflineFailureAt = 0;
  statusSnapshot = {
    configuredUrl: url,
    status: 'online',
    latencyMs: typeof latencyMs === 'number' ? Math.max(1, Math.round(latencyMs)) : statusSnapshot.latencyMs,
    lastCheckedAt: new Date().toISOString(),
    lastError: null
  };
  notifyListeners();
}

export function recordLocalServerUnreachable(reason?: string) {
  const url = getConfiguredLocalServerUrl();
  if (!url) return;
  lastOfflineFailureAt = Date.now();
  statusSnapshot = {
    configuredUrl: url,
    status: 'offline',
    latencyMs: null,
    lastCheckedAt: new Date().toISOString(),
    lastError: reason || 'Local Server unreachable'
  };
  notifyListeners();
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_LOCAL_SERVER_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function checkLocalServerHealth(
  urlOverride?: string,
  timeoutMs: number = DEFAULT_LOCAL_SERVER_TIMEOUT_MS
): Promise<LocalServerStatusSnapshot> {
  const targetRaw = urlOverride !== undefined ? urlOverride : getConfiguredLocalServerUrl();
  const validation = validateAndNormalizeLocalServerUrl(targetRaw);

  if (!validation.valid) {
    const invalidSnap: LocalServerStatusSnapshot = {
      configuredUrl: '',
      status: 'offline',
      latencyMs: null,
      lastCheckedAt: new Date().toISOString(),
      lastError: validation.error
    };
    if (urlOverride === undefined) {
      statusSnapshot = invalidSnap;
      notifyListeners();
    }
    return invalidSnap;
  }

  const baseUrl = validation.normalized;
  if (!baseUrl) {
    const emptySnap: LocalServerStatusSnapshot = {
      configuredUrl: '',
      status: 'unconfigured',
      latencyMs: null,
      lastCheckedAt: null,
      lastError: null
    };
    if (urlOverride === undefined) {
      statusSnapshot = emptySnap;
      notifyListeners();
    }
    return emptySnap;
  }

  const isActiveUrl = baseUrl === getConfiguredLocalServerUrl();
  if (isActiveUrl) {
    statusSnapshot = {
      ...statusSnapshot,
      configuredUrl: baseUrl,
      status: statusSnapshot.status === 'online' ? 'online' : 'checking'
    };
    notifyListeners();
  }

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/api/sync/status`,
      { method: 'GET', cache: 'no-store' },
      timeoutMs
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json().catch(() => null);
    if (!json || json.success === false) {
      throw new Error('Unexpected response from Local Server');
    }
    const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const latency = Math.max(1, Math.round(endedAt - startedAt));
    const okSnap: LocalServerStatusSnapshot = {
      configuredUrl: baseUrl,
      status: 'online',
      latencyMs: latency,
      lastCheckedAt: new Date().toISOString(),
      lastError: null
    };
    if (isActiveUrl) {
      lastOfflineFailureAt = 0;
      statusSnapshot = okSnap;
      notifyListeners();
    }
    return okSnap;
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    const errMsg = isAbort
      ? `Connection timed out after ${(timeoutMs / 1000).toFixed(1)}s`
      : err?.message || 'Unable to reach Local Server';
    const failSnap: LocalServerStatusSnapshot = {
      configuredUrl: baseUrl,
      status: 'offline',
      latencyMs: null,
      lastCheckedAt: new Date().toISOString(),
      lastError: errMsg
    };
    if (isActiveUrl) {
      lastOfflineFailureAt = Date.now();
      statusSnapshot = failSnap;
      notifyListeners();
    }
    return failSnap;
  }
}

export async function saveConfiguredLocalServerUrl(rawUrl: string): Promise<{
  ok: boolean;
  error?: string;
  snapshot: LocalServerStatusSnapshot;
}> {
  const v = validateAndNormalizeLocalServerUrl(rawUrl);
  if (!v.valid) {
    return {
      ok: false,
      error: v.error || 'Invalid URL',
      snapshot: getLocalServerStatusSnapshot()
    };
  }

  lastOfflineFailureAt = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      if (v.normalized) {
        localStorage.setItem(LOCAL_SERVER_URL_STORAGE_KEY, v.normalized);
      } else {
        localStorage.removeItem(LOCAL_SERVER_URL_STORAGE_KEY);
      }
    }
  } catch {}

  if (!v.normalized) {
    statusSnapshot = {
      configuredUrl: '',
      status: 'unconfigured',
      latencyMs: null,
      lastCheckedAt: null,
      lastError: null
    };
    notifyListeners();
    try {
      window.dispatchEvent(new CustomEvent('polycables_local_server_config_changed', { detail: { url: '' } }));
    } catch {}
    return { ok: true, snapshot: { ...statusSnapshot } };
  }

  statusSnapshot = {
    configuredUrl: v.normalized,
    status: 'checking',
    latencyMs: null,
    lastCheckedAt: null,
    lastError: null
  };
  notifyListeners();
  try {
    window.dispatchEvent(
      new CustomEvent('polycables_local_server_config_changed', { detail: { url: v.normalized } })
    );
  } catch {}

  const snap = await checkLocalServerHealth(v.normalized, DEFAULT_LOCAL_SERVER_TIMEOUT_MS);
  startLocalServerHealthMonitor();
  return { ok: true, snapshot: snap };
}

export function clearConfiguredLocalServerUrl(): LocalServerStatusSnapshot {
  lastOfflineFailureAt = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LOCAL_SERVER_URL_STORAGE_KEY);
    }
  } catch {}
  statusSnapshot = {
    configuredUrl: '',
    status: 'unconfigured',
    latencyMs: null,
    lastCheckedAt: null,
    lastError: null
  };
  notifyListeners();
  try {
    window.dispatchEvent(new CustomEvent('polycables_local_server_config_changed', { detail: { url: '' } }));
  } catch {}
  return { ...statusSnapshot };
}

function shouldAttemptLocalServer(forceCheck: boolean = false): string | null {
  const baseUrl = getConfiguredLocalServerUrl();
  if (!baseUrl) return null;
  if (!forceCheck && statusSnapshot.status === 'offline' && lastOfflineFailureAt > 0) {
    if (Date.now() - lastOfflineFailureAt < FAST_OFFLINE_COOLDOWN_MS) {
      return null;
    }
  }
  return baseUrl;
}

export async function localServerFetch(
  apiPath: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_LOCAL_SERVER_TIMEOUT_MS,
  options?: { forceCheck?: boolean }
): Promise<Response | null> {
  const baseUrl = shouldAttemptLocalServer(options?.forceCheck);
  if (!baseUrl) return null;

  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const res = await fetchWithTimeout(`${baseUrl}${cleanPath}`, init, timeoutMs);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    recordLocalServerReachable(endedAt - startedAt);
    return res;
  } catch (err: any) {
    const reason = err?.name === 'AbortError'
      ? `Timeout (${(timeoutMs / 1000).toFixed(1)}s)`
      : (err?.message || 'Offline');
    recordLocalServerUnreachable(reason);
    return null;
  }
}

export async function localServerPullState(
  timeoutMs: number = DEFAULT_LOCAL_SERVER_TIMEOUT_MS,
  forceCheck: boolean = false
): Promise<{ ok: boolean; syncRes?: any; itemsRes?: any; baseUrl?: string }> {
  const baseUrl = shouldAttemptLocalServer(forceCheck);
  if (!baseUrl) return { ok: false };

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const [syncResp, itemsResp] = await Promise.all([
      fetchWithTimeout(`${baseUrl}/api/sync`, { method: 'GET', cache: 'no-store' }, timeoutMs),
      fetchWithTimeout(`${baseUrl}/api/items`, { method: 'GET', cache: 'no-store' }, timeoutMs).catch(() => null)
    ]);

    if (!syncResp.ok) {
      throw new Error(`HTTP ${syncResp.status}`);
    }
    const syncRes = await syncResp.json().catch(() => null);
    if (!syncRes || !syncRes.success) {
      throw new Error('Invalid Local Server sync payload');
    }
    const itemsRes = itemsResp && itemsResp.ok ? await itemsResp.json().catch(() => null) : null;
    const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    recordLocalServerReachable(endedAt - startedAt);
    return { ok: true, syncRes, itemsRes, baseUrl };
  } catch (err: any) {
    const reason = err?.name === 'AbortError'
      ? `Timeout (${(timeoutMs / 1000).toFixed(1)}s)`
      : (err?.message || 'Unreachable');
    recordLocalServerUnreachable(reason);
    return { ok: false };
  }
}

export async function localServerPushSync(
  clientId: string,
  patch: Record<string, any>,
  timeoutMs: number = DEFAULT_LOCAL_SERVER_TIMEOUT_MS
): Promise<{ ok: boolean; version?: number }> {
  const res = await localServerFetch(
    '/api/sync',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, patch })
    },
    timeoutMs
  );
  if (!res) return { ok: false };
  try {
    const json = await res.json();
    return { ok: true, version: Number(json?.version || 0) };
  } catch {
    return { ok: true };
  }
}

export async function localServerPushDelete(
  clientId: string,
  ids: string[],
  extra?: Record<string, any>,
  timeoutMs: number = DEFAULT_LOCAL_SERVER_TIMEOUT_MS
): Promise<boolean> {
  const res = await localServerFetch(
    '/api/sync/delete',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, ids, ...(extra || {}) })
    },
    timeoutMs
  );
  return Boolean(res);
}

export async function localServerPushRestore(
  payload: Record<string, any>,
  timeoutMs: number = DEFAULT_LOCAL_SERVER_TIMEOUT_MS
): Promise<{ ok: boolean; version?: number }> {
  const res = await localServerFetch(
    '/api/sync/restore',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    },
    timeoutMs
  );
  if (!res) return { ok: false };
  try {
    const json = await res.json();
    return { ok: true, version: Number(json?.version || 0) };
  } catch {
    return { ok: true };
  }
}

export function startLocalServerHealthMonitor(): void {
  if (typeof window === 'undefined') return;
  if (monitorIntervalId) return;

  const tick = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const url = getConfiguredLocalServerUrl();
    if (!url) return;
    checkLocalServerHealth(url, DEFAULT_LOCAL_SERVER_TIMEOUT_MS).catch(() => {});
  };

  const initialUrl = getConfiguredLocalServerUrl();
  if (initialUrl) {
    tick();
  }

  monitorIntervalId = setInterval(() => {
    tick();
  }, 15000);
}
