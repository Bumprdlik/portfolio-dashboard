/**
 * Trading 212 API wrapper
 *
 * Autentizace: Basic Auth (base64(apiKey:apiSecret))
 * Poznámka: pokud T212 používá pouze Bearer token (bez secretu),
 *   změňte getAuthHeader() na `return \`Bearer \${_credentials.apiKey}\``
 *   a vynechte pole apiSecret v onboarding formuláři.
 *
 * PROXY_URL: nastavte na URL Cloudflare Workeru pro produkční nasazení.
 *   Prázdný řetězec = přímé volání (selže kvůli CORS v prohlížeči).
 */

const T212_BASE = 'https://live.trading212.com/api/v0';

// Přepínač mezi dev (přímé volání) a prod (Cloudflare Worker)
export let PROXY_URL = '';

let _credentials = null;
let _rateLimitRemaining = Infinity;
let _rateLimitReset = null;
let _pendingRateLimitWait = null;

// ── Nastavení ─────────────────────────────────────────────────────────────────

export function setCredentials(apiKey, apiSecret) {
  _credentials = { apiKey, apiSecret };
}

export function setProxyUrl(url) {
  PROXY_URL = url ? url.replace(/\/$/, '') : '';
}

export function hasCredentials() {
  return !!_credentials?.apiKey;
}

export function getRateLimitInfo() {
  return { remaining: _rateLimitRemaining, reset: _rateLimitReset };
}

// ── Interní fetch helper ───────────────────────────────────────────────────────

function getAuthHeader() {
  if (!_credentials) throw new Error('API přihlašovací údaje nejsou nastaveny.');
  const { apiKey, apiSecret } = _credentials;
  if (apiSecret) {
    // Basic Auth: base64(apiKey:apiSecret)
    return `Basic ${btoa(`${apiKey}:${apiSecret}`)}`;
  }
  // Fallback: jen API klíč jako Bearer token
  return `Bearer ${apiKey}`;
}

async function waitForRateLimit() {
  if (_rateLimitRemaining > 0) return;
  if (_pendingRateLimitWait) return _pendingRateLimitWait;

  const resetAt = _rateLimitReset ?? Date.now() + 5000;
  const wait = Math.max(0, resetAt - Date.now()) + 100; // +100 ms buffer

  _pendingRateLimitWait = new Promise((resolve) => setTimeout(resolve, wait)).then(() => {
    _pendingRateLimitWait = null;
    _rateLimitRemaining = Infinity;
  });
  return _pendingRateLimitWait;
}

async function apiFetch(endpoint, options = {}) {
  await waitForRateLimit();

  // T212 nextPagePath vrací /api/v0/... – odstraníme prefix, aby se nezdvojoval
  const cleanEndpoint = endpoint.replace(/^\/api\/v0/, '');
  const baseUrl = PROXY_URL ? `${PROXY_URL}/api/v0` : T212_BASE;
  const url = `${baseUrl}${cleanEndpoint}`;

  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: getAuthHeader(),
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.headers ?? {}),
    },
  });

  // Aktualizujeme rate limit z hlaviček
  const remaining = response.headers.get('x-ratelimit-remaining');
  const reset = response.headers.get('x-ratelimit-reset');
  if (remaining !== null) _rateLimitRemaining = parseInt(remaining, 10);
  if (reset !== null) _rateLimitReset = parseInt(reset, 10) * 1000; // sekundy → ms

  // Indikátor offline (ze Service Workeru)
  const isOffline = response.headers.get('x-sw-offline') === 'true';

  if (!response.ok) {
    let message = `API chyba ${response.status}`;
    try {
      const body = await response.json();
      message = body.message ?? body.error ?? message;
    } catch { /* ignore */ }

    if (response.status === 401) throw Object.assign(new Error('Neplatný API klíč nebo secret. Zkontrolujte nastavení.'), { code: 'UNAUTHORIZED' });
    if (response.status === 403) throw Object.assign(new Error('Přístup zamítnut. Zkontrolujte oprávnění API klíče.'), { code: 'FORBIDDEN' });
    if (response.status === 429) throw Object.assign(new Error('Překročen rate limit. Opakuji automaticky...'), { code: 'RATE_LIMIT' });
    throw Object.assign(new Error(message), { code: 'API_ERROR', status: response.status });
  }

  const data = await response.json();
  return { data, isOffline };
}

// ── Veřejné API funkce ────────────────────────────────────────────────────────

/** Seznam instrumentů s názvy – cached 24h v localStorage */
export async function getInstruments() {
  const LS_KEY = 'p212_instruments';
  const TTL = 24 * 60 * 60 * 1000;
  try {
    const cached = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null');
    if (cached && Date.now() - cached.ts < TTL) return cached.data;
  } catch { /* ignore */ }

  const { data } = await apiFetch('/equity/metadata/instruments');
  const list = Array.isArray(data) ? data : (data?.instruments ?? []);
  try { localStorage.setItem(LS_KEY, JSON.stringify({ data: list, ts: Date.now() })); } catch { /* ignore */ }
  return list;
}

/** Informace o účtu – cached v localStorage (5 minut), aby přežila page refresh */
export async function getAccountInfo() {
  const LS_KEY = 'p212_account_info';
  const TTL = 5 * 60 * 1000;
  try {
    const cached = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null');
    if (cached && Date.now() - cached.ts < TTL) return { data: cached.data, isOffline: false };
  } catch { /* ignore */ }
  const result = await apiFetch('/equity/account/info');
  if (result.data) {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ data: result.data, ts: Date.now() })); } catch { /* ignore */ }
  }
  return result;
}


/** Cash dostupný na účtu */
export async function getAccountCash() {
  return apiFetch('/equity/account/cash');
}

/** Všechny otevřené pozice */
export async function getPortfolioPositions() {
  return apiFetch('/equity/portfolio');
}

/** Konkrétní pozice podle tickeru */
export async function getPosition(ticker) {
  return apiFetch(`/equity/portfolio/${encodeURIComponent(ticker)}`);
}

/** Historie příkazů (stránkování přes cursor) */
export async function getOrderHistory(cursor = 0, limit = 50) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', String(cursor));
  return apiFetch(`/equity/history/orders?${params}`);
}

/** Historie dividend */
export async function getDividendHistory(cursor = 0, limit = 50) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', String(cursor));
  return apiFetch(`/history/dividends?${params}`);
}

/** Načte celou historii dividend (všechny stránky) */
export async function getAllDividends() {
  const all = [];
  // nextPagePath je celá cesta, např. "/history/dividends?cursor=123&limit=50"
  let nextPath = '/history/dividends?limit=50';

  while (nextPath) {
    const { data } = await apiFetch(nextPath);
    const items = data?.items ?? (Array.isArray(data) ? data : []);
    all.push(...items);
    nextPath = data?.nextPagePath ?? null;
  }
  return all;
}

/** Načte celou historii příkazů (všechny stránky) */
export async function getAllOrders() {
  const all = [];
  let nextPath = '/equity/history/orders?limit=50';

  while (nextPath) {
    const { data } = await apiFetch(nextPath);
    const items = data?.items ?? (Array.isArray(data) ? data : []);
    all.push(...items);
    nextPath = data?.nextPagePath ?? null;
  }
  return all;
}
