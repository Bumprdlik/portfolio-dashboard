# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Vývoj lokálně

Aplikace nevyžaduje žádný build krok. Stačí statický HTTP server (ES modules a Service Worker nefungují přes `file://`):

```bash
npx serve .
# nebo
python3 -m http.server 8080
```

### Nasazení Cloudflare Worker (CORS proxy)

```bash
wrangler deploy proxy/worker.js --name portfolio212-proxy --compatibility-date 2026-03-20
```

Po nasazení se Worker dostupný na `https://portfolio212-proxy.<subdomain>.workers.dev`. URL je nutné zadat v nastavení aplikace jako CORS Proxy URL.

## Architektura

Čistě statická PWA bez builderu, bez frameworku, bez backendu.

```
src/api.js      ← T212 REST API wrapper (auth, rate limit, stránkování)
src/etf.js      ← ETF složení + výpočet skutečné expozice
src/charts.js   ← Chart.js inicializace, tabulka pozic, formátování
src/app.js      ← state management, fetch orchestrace, UI logika
sw.js           ← Service Worker (cache-first static, network-first API)
proxy/worker.js ← Cloudflare Worker (CORS proxy pro T212 + ETF CSV)
```

### Datový tok

1. `app.js:init()` → načte credentials z localStorage → `fetchAndRender()`
2. `fetchAndRender()` paralelně volá `getPortfolioPositions`, `getAccountInfo`, `getAccountCash`
3. `normalizePositions()` dopočítá `currentValue = quantity × currentPrice` (EUR), `totalPpl = ppl + fxPpl` (CZK)
4. `fetchSecondaryData()` paralelně načte `getInstruments` + `getAllOrders`, mapuje jména na pozice
5. Render: `renderMetricCards` → `updatePositionsTable` → `updatePerformanceChart`

### Klíčové datové modely T212 API

- `currentPrice` / `averagePrice` → v EUR (obchodní měna nástroje)
- `ppl` / `fxPpl` → v CZK (účetní měna účtu, nerealizovaný P&L)
- `accountCash.total` → přesná celková hodnota portfolia v CZK
- `accountCash.invested` → celková investovaná částka v CZK
- `nextPagePath` → celá cesta `/api/v0/equity/history/orders?cursor=X&limit=50` (ne jen cursor hodnota)

### Proxy routing

`src/api.js:apiFetch()` stripuje `/api/v0` prefix z endpointu před sestavením URL, aby nedošlo ke zdvojení při použití `nextPagePath`:
```js
const cleanEndpoint = endpoint.replace(/^\/api\/v0/, '');
const baseUrl = PROXY_URL ? `${PROXY_URL}/api/v0` : T212_BASE;
```

`proxy/worker.js` má dva módy:
- `/api/v0/*` → přeposílá na `live.trading212.com` s Authorization hlavičkou
- `?url=<etf-csv-url>` → obecný proxy pro ETF CSV (jen whitelisted domény)

### Caching strategie

| Data | Cache | TTL |
|------|-------|-----|
| Instruments (názvy) | localStorage `p212_instruments` | 24 h |
| Account info | localStorage `p212_account_info` | 5 min |
| ETF složení | localStorage `p212_etf_<TICKER>` | 24 h |
| Ostatní data (positions, orders) | localStorage `p212_data_cache` | jen pro fast first paint |
| Statické assety | Service Worker `p212-static-v2` | cache-first |
| API odpovědi | Service Worker `p212-api-v2` | network-first, 30 min fallback |

Po změně `sw.js` je nutné zvednout `CACHE_VERSION`, jinak prohlížeč servíruje starý kód z SW cache.

### ETF překryv

`ETF_CATALOG` v `src/etf.js` mapuje tickery na URL CSV souborů. Je exportován pro použití v `app.js` (detekce, jestli portfolio obsahuje known ETF tickery). T212 AutoInvest ETF mají suffix `d_EQ` (např. `QGRWd_EQ`) – tyto tickery v katalogu nejsou, proto sekce ETF překryvu ukazuje jen přímé pozice.
