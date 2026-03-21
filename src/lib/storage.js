/** Sdílené localStorage klíče a helpers */

export const LS_CREDS  = 'p212_credentials';
export const LS_PROXY  = 'p212_proxy_url';
export const LS_CACHE  = 'p212_data_cache';
export const LS_THEME  = 'p212_theme';

export function loadCreds() {
  try {
    const raw = localStorage.getItem(LS_CREDS);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.apiKey ? parsed : null;
  } catch { return null; }
}

export function saveCreds(apiKey, apiSecret, proxyUrl) {
  localStorage.setItem(LS_CREDS, JSON.stringify({ apiKey, apiSecret }));
  if (proxyUrl) localStorage.setItem(LS_PROXY, proxyUrl);
  else localStorage.removeItem(LS_PROXY);
}
