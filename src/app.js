/**
 * app.js – hlavní logika Portfolio 212 dashboardu.
 */

import {
  setCredentials,
  setProxyUrl,
  getAccountInfo,
  getAccountCash,
  getPortfolioPositions,
  getAllOrders,
  getInstruments,
  getRateLimitInfo,
} from './api.js';

import { fetchAllETFHoldings, calculateOverlap, ETF_CATALOG } from './etf.js';

import {
  initCharts,
  updatePerformanceChart,
  updatePositionsTable,
  updateETFOverlapTable,
  formatCurrency,
  setPerformanceChartLoading,
} from './charts.js';

// ── Konstanty ─────────────────────────────────────────────────────────────────

const REFRESH_INTERVAL_MS = 60_000; // 60 sekund
const LS_CREDS = 'p212_credentials';
const LS_PROXY = 'p212_proxy_url';
const LS_CACHE = 'p212_data_cache';
const LS_THEME = 'p212_theme';

// ── Stav aplikace ─────────────────────────────────────────────────────────────

const state = {
  positions: [],
  accountInfo: null,
  accountCash: null,
  dividends: [],
  orders: [],
  instrumentMap: {},
  currency: 'CZK',
  isLoading: false,
  isOffline: false,
  lastUpdate: null,
  refreshTimer: null,
};

// ── DOM elementy ──────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

// ── Inicializace ──────────────────────────────────────────────────────────────

async function init() {
  registerServiceWorker();
  loadTheme();
  setupThemeToggle();

  const creds = loadCredentials();
  if (!creds) {
    showOnboarding();
    return;
  }

  applyCredentials(creds);
  hideOnboarding();
  showApp();
  initCharts();
  setPerformanceChartLoading(true);
  showLoadingSkeleton(true);

  // Načteme cache ihned pro fast first paint
  const cached = loadCachedData();
  if (cached) renderAllData(cached);

  await fetchAndRender();
  startAutoRefresh();
}

// ── Service Worker ────────────────────────────────────────────────────────────

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((err) => {
    console.warn('[SW] Registrace selhala:', err);
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    showToast('Aplikace aktualizována. Obnovuji...', 'info');
    setTimeout(() => location.reload(), 1500);
  });
}

// ── Přihlašovací údaje ────────────────────────────────────────────────────────

function loadCredentials() {
  try {
    const raw = localStorage.getItem(LS_CREDS);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.apiKey) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCredentials(apiKey, apiSecret, proxyUrl) {
  localStorage.setItem(LS_CREDS, JSON.stringify({ apiKey, apiSecret }));
  if (proxyUrl) localStorage.setItem(LS_PROXY, proxyUrl);
  else localStorage.removeItem(LS_PROXY);
}

function applyCredentials({ apiKey, apiSecret }) {
  setCredentials(apiKey, apiSecret);
  const proxyUrl = localStorage.getItem(LS_PROXY) ?? '';
  setProxyUrl(proxyUrl);

  const proxyInput = $('settings-proxy-url');
  if (proxyInput) proxyInput.value = proxyUrl;
}

// ── Témata ────────────────────────────────────────────────────────────────────

function loadTheme() {
  const saved = localStorage.getItem(LS_THEME);
  if (saved) {
    document.documentElement.setAttribute('data-theme', saved);
  }
}

function setupThemeToggle() {
  const btn = $('theme-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(LS_THEME, next);
    updateThemeIcon();
  });
  updateThemeIcon();
}

function updateThemeIcon() {
  const btn = $('theme-toggle');
  if (!btn) return;
  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  btn.innerHTML = isDark
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
}

// ── UI zobrazení ──────────────────────────────────────────────────────────────

function showOnboarding() {
  $('onboarding-modal')?.classList.remove('hidden');
}

function hideOnboarding() {
  $('onboarding-modal')?.classList.add('hidden');
}

function showApp() {
  $('app')?.classList.remove('hidden');
}

function showLoadingSkeleton(show) {
  state.isLoading = show;
  document.querySelectorAll('.metric-value').forEach((el) => {
    el.classList.toggle('skeleton', show);
  });
}

function updateLastUpdateBadge() {
  const el = $('last-update');
  if (!el || !state.lastUpdate) return;
  const t = new Date(state.lastUpdate);
  el.textContent = `Aktualizováno: ${t.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}`;
  el.title = t.toLocaleString('cs-CZ');
}

function setOfflineBadge(offline) {
  state.isOffline = offline;
  const badge = $('offline-badge');
  if (badge) badge.classList.toggle('hidden', !offline);
}

// ── Normalizace dat z T212 API ────────────────────────────────────────────────
// T212 vrací:
//   currentPrice / averagePrice → v obchodní měně ETF (EUR)
//   ppl / fxPpl                 → v účetní měně účtu (Kč)
// currentValue je proto v EUR; pro Kč hodnoty používáme accountCash.total

function normalizePositions(rawPositions) {
  console.group('[T212] RAW pozice z API (/equity/portfolio)');
  console.log(`Počet pozic: ${rawPositions.length}`);
  if (rawPositions.length > 0) {
    console.log('Ukázka první pozice (raw):', rawPositions[0]);
    console.log('Klíče raw pozice:', Object.keys(rawPositions[0]));
    console.log('ℹ️  Pozice NEMAJÍ currencyCode – T212 API ho nevrací. Defaultujeme na EUR (ceny jsou vždy v EUR).');
    console.table(rawPositions.map((p) => ({
      ticker:       p.ticker,
      'množství (quantity)':     p.quantity,        // počet kusů/podílů
      'cena EUR (currentPrice)': p.currentPrice,    // aktuální cena v EUR
      'avg cena EUR (averagePrice)': p.averagePrice,// průměrná nákupní cena v EUR
      'hodnota EUR (qty×price)': (p.quantity ?? 0) * (p.currentPrice ?? 0),
      'P&L Kč (ppl)':    p.ppl,     // nerealizovaný P&L v CZK
      'FX P&L Kč (fxPpl)': p.fxPpl, // měnový P&L v CZK
      'P&L celkem Kč':   (p.ppl ?? 0) + (p.fxPpl ?? 0),
      'měna → vždy EUR': 'EUR',
    })));
  }
  console.groupEnd();

  return rawPositions.map((pos) => ({
    ...pos,
    // Hodnota pozice v EUR (obchodní měna nástroje)
    currentValue: (pos.quantity ?? 0) * (pos.currentPrice ?? 0),
    // Celkový P&L v Kč = nerealizovaný (ppl) + FX složka (fxPpl)
    totalPpl: (pos.ppl ?? 0) + (pos.fxPpl ?? 0),
    fullName: pos.fullName ?? pos.ticker ?? '',
    sector: pos.sector ?? 'Neznámý',
    country: pos.countryOfOrigin ?? pos.country ?? 'Unknown',
    currencyCode: pos.currencyCode ?? 'EUR',
  }));
}

// ── Fetch a render ────────────────────────────────────────────────────────────

async function fetchAndRender() {
  if (state.isLoading && state.positions.length > 0) return; // debounce
  state.isLoading = true;

  try {
    const [posResult, accountResult, cashResult] = await Promise.allSettled([
      getPortfolioPositions(),
      getAccountInfo(),
      getAccountCash(),
    ]);

    const positions = posResult.status === 'fulfilled'
      ? (posResult.value.data ?? [])
      : state.positions;

    const accountInfo = accountResult.status === 'fulfilled'
      ? accountResult.value.data
      : state.accountInfo;

    const accountCash = cashResult.status === 'fulfilled'
      ? cashResult.value.data
      : state.accountCash;

    const isOffline = [posResult, accountResult].some(
      (r) => r.status === 'fulfilled' && r.value.isOffline
    );

    setOfflineBadge(isOffline);
    if (isOffline) showToast('Zobrazuji offline data z cache.', 'warning', 4000);

    console.group('[T212] accountInfo (/equity/account/info)');
    console.log(accountInfo);
    console.groupEnd();

    console.group('[T212] accountCash (/equity/account/cash)');
    console.log(accountCash);
    console.table([{
      'celková hodnota (total)':    accountCash?.total,
      'investováno (invested)':     accountCash?.invested,
      'volná hotovost (free)':      accountCash?.free,
      'nerealizovaný P&L (ppl)':    accountCash?.ppl,
      'realizovaný P&L (result)':   accountCash?.result,
      'blokováno (blocked)':        accountCash?.blocked,
      'měna':                       accountCash?.currencyCode,
    }]);
    console.groupEnd();

    state.positions = normalizePositions(Array.isArray(positions) ? positions : []);
    state.accountInfo = accountInfo;
    state.accountCash = accountCash;
    state.currency = accountInfo?.currencyCode ?? 'CZK';

    // Dividendy a objednávky (méně urgentní – neblokujeme render)
    fetchSecondaryData();

    state.lastUpdate = Date.now();
    cacheData();
    renderAllData(state);

  } catch (err) {
    handleFetchError(err);
  } finally {
    state.isLoading = false;
    showLoadingSkeleton(false);
  }
}

async function fetchSecondaryData() {
  try {
    const [instruments, orders] = await Promise.allSettled([
      getInstruments(),
      getAllOrders(),
    ]);

    if (instruments.status === 'fulfilled' && instruments.value?.length) {
      const map = Object.fromEntries(instruments.value.map((i) => [i.ticker, i]));
      state.positions = state.positions.map((pos) => {
        const meta = map[pos.ticker];
        return meta ? { ...pos, fullName: meta.name ?? meta.shortName ?? pos.fullName } : pos;
      });
      updatePositionsTable(state.positions, state.currency);
    }

    if (orders.status === 'fulfilled') state.orders = orders.value;

    renderPerformanceChart();
    cacheData();
  } catch { /* sekundární chyby tiše ignorujeme */ }
}

function handleFetchError(err) {
  console.error('[App] Chyba načítání dat:', err);
  const code = err.code;

  if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') {
    showToast(`${err.message} Otevřete nastavení.`, 'error', 8000);
    $('settings-btn')?.classList.add('pulse');
  } else if (code === 'RATE_LIMIT') {
    const { reset } = getRateLimitInfo();
    const waitSec = reset ? Math.ceil((reset - Date.now()) / 1000) : 5;
    showToast(`Rate limit. Zkouším za ${waitSec} s.`, 'warning', 5000);
    setTimeout(fetchAndRender, waitSec * 1000 + 500);
  } else if (err.message?.includes('CORS') || err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError')) {
    showToast('CORS chyba. Nastavte Cloudflare Worker proxy v nastavení.', 'error', 10000);
  } else {
    showToast(`Chyba: ${err.message}`, 'error', 6000);
  }
}

// ── Render funkce ─────────────────────────────────────────────────────────────

function renderAllData(data) {
  renderMetricCards(data);
  renderPositionsSection(data);
  renderPerformanceChart(data);
  updateLastUpdateBadge();
}

function renderMetricCards({ positions = [], accountCash, currency = 'CZK', dividends = [] }) {
  // Hodnota portfolia = pouze investice, bez volné hotovosti (accountCash.total - accountCash.free)
  const totalValue = accountCash?.total != null
    ? accountCash.total - (accountCash.free ?? 0)
    : positions.reduce((s, p) => s + (p.currentValue ?? 0), 0);

  // accountCash.invested = celková investovaná částka v Kč
  const totalInvested = accountCash?.invested ?? 0;

  // ppl = nerealizovaný P&L, result = realizovaný P&L – oboje v Kč
  const totalReturn = (accountCash?.ppl ?? 0) + (accountCash?.result ?? 0);
  const totalReturnPct = totalInvested > 0 ? (totalReturn / totalInvested) * 100 : 0;

  const ytd = new Date().getFullYear();
  const dividendsYTD = dividends
    .filter((d) => new Date(d.paidOn ?? d.date).getFullYear() === ytd)
    .reduce((s, d) => s + (d.amount ?? d.amountInEuro ?? 0), 0);

  setText('portfolio-value', formatCurrency(totalValue, currency));
  setText('portfolio-change', `Hotovost: ${formatCurrency(accountCash?.free ?? 0, currency)}`, '');
  setText('account-total', `Celkem: ${formatCurrency(accountCash?.total ?? 0, currency)}`, '');

  const retSign = totalReturn >= 0 ? '+' : '';
  setText('total-return', `${retSign}${formatCurrency(totalReturn, currency)}`);
  setText('total-return-pct', `${retSign}${totalReturnPct.toFixed(2)} %`, totalReturn >= 0 ? 'positive' : 'negative');

  setText('dividends-ytd', formatCurrency(dividendsYTD, currency));
  setText('dividends-ytd-count', `${dividends.length} vyplacení celkem`);

  setText('positions-count', String(positions.length));
  setText('positions-detail', `Investováno: ${formatCurrency(totalInvested, currency)}`);
}

function renderPositionsSection({ positions = [], currency = 'EUR' }) {
  updatePositionsTable(positions, currency);
}


function renderPerformanceChart(data = state) {
  const orders = data.orders ?? state.orders;
  const positions = data.positions ?? state.positions;
  const accountCash = data.accountCash ?? state.accountCash;
  if (!orders.length && !positions.length) return;

  const { history, currentValue } = buildPortfolioHistory(orders, accountCash);
  if (history.length > 0) setPerformanceChartLoading(false);
  updatePerformanceChart(history, currentValue, [], 'CZK');
}

/**
 * Rekonstrukce vývoje portfolia z příkazů v CZK.
 * Vrací:
 *   history      – kumulativně investované CZK po dnech (včetně dnešku)
 *   currentValue – skutečná hodnota portfolia dnes z accountCash.total (CZK)
 *
 * Graf pak zobrazuje dvě čáry: co bylo vloženo vs. co to dnes stojí.
 */
function buildPortfolioHistory(orders, accountCash) {
  const currentValue = accountCash?.total != null
    ? accountCash.total - (accountCash.free ?? 0)
    : 0;

  if (!orders.length) return { history: [], currentValue };

  // Skupinujeme investované CZK po dnech (walletImpact.netValue)
  const dayMap = new Map();
  for (const order of orders) {
    const date = (order.fill?.filledAt ?? order.order?.createdAt ?? '').split('T')[0];
    if (!date) continue;
    const czk = Math.abs(order.fill?.walletImpact?.netValue ?? order.order?.filledValue ?? 0);
    const side = order.order?.side ?? 'BUY';
    const prev = dayMap.get(date) ?? 0;
    dayMap.set(date, prev + (side === 'SELL' ? -czk : czk));
  }

  // Kumulativní součet investic
  const sorted = [...dayMap.entries()].sort(([a], [b]) => a.localeCompare(b));
  let cumulative = 0;
  const history = sorted.map(([date, delta]) => {
    cumulative += delta;
    return { date, value: cumulative };
  });

  // Přidáme dnešní bod do investiční linie (stejná kumulativní hodnota, jen doplníme datum)
  const today = new Date().toISOString().split('T')[0];
  if (history.length > 0 && history[history.length - 1].date !== today) {
    history.push({ date: today, value: cumulative });
  }

  return { history, currentValue };
}

// ── ETF Překryv ───────────────────────────────────────────────────────────────

async function loadETFOverlap() {
  const btn = $('refresh-etf-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Načítám...';
  }

  try {
    const etfMap = await fetchAllETFHoldings(state.positions);
    const overlap = calculateOverlap(state.positions, etfMap);
    updateETFOverlapTable(overlap);

    const knownEtfInPortfolio = state.positions.some((p) => ETF_CATALOG[p.ticker?.toUpperCase()]);
    if (!etfMap.size) {
      if (!knownEtfInPortfolio) {
        showToast('Portfolio neobsahuje žádné ETF z katalogu (IWDA, CSPX, EQQQ…).', 'info', 5000);
      } else {
        showToast('Žádná ETF data nebyla načtena. Nastavte CORS proxy.', 'warning', 5000);
      }
    } else {
      showToast(`ETF data načtena pro ${etfMap.size} fondů.`, 'success', 3000);
    }
  } catch (err) {
    showToast(`Chyba ETF: ${err.message}`, 'error', 5000);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Obnovit ETF data';
    }
  }
}

// ── Auto refresh ──────────────────────────────────────────────────────────────

function startAutoRefresh() {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  state.refreshTimer = setInterval(fetchAndRender, REFRESH_INTERVAL_MS);
}

// ── Cache ─────────────────────────────────────────────────────────────────────

function cacheData() {
  try {
    localStorage.setItem(
      LS_CACHE,
      JSON.stringify({
        positions: state.positions,
        accountInfo: state.accountInfo,
        accountCash: state.accountCash,
        dividends: state.dividends,
        orders: state.orders,
        currency: state.currency,
        lastUpdate: state.lastUpdate,
      })
    );
  } catch { /* QuotaExceededError – ignorujeme */ }
}

function loadCachedData() {
  try {
    const raw = localStorage.getItem(LS_CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// ── Toast notifikace ──────────────────────────────────────────────────────────

const _toastTimers = new Map();

export function showToast(message, type = 'info', duration = 5000) {
  const container = $('toast-container');
  if (!container) return;

  const id = `toast-${Date.now()}`;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.id = id;
  toast.setAttribute('role', 'alert');
  toast.innerHTML = `
    <span class="toast-icon">${toastIcon(type)}</span>
    <span class="toast-msg">${escHtml(message)}</span>
    <button class="toast-close" aria-label="Zavřít">×</button>
  `;

  toast.querySelector('.toast-close').addEventListener('click', () => removeToast(id));
  container.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add('toast-visible'));

  if (duration > 0) {
    _toastTimers.set(id, setTimeout(() => removeToast(id), duration));
  }
}

function removeToast(id) {
  clearTimeout(_toastTimers.get(id));
  _toastTimers.delete(id);
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('toast-visible');
  el.addEventListener('transitionend', () => el.remove(), { once: true });
}

function toastIcon(type) {
  return { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' }[type] ?? 'ℹ';
}

// ── Pomocné funkce ────────────────────────────────────────────────────────────

function setText(id, text, className = '') {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  if (className !== '') {
    el.className = `metric-change ${className}`;
  }
}


function escHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ── Event listeners ───────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  // Onboarding formulář
  $('onboarding-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const apiKey = $('api-key')?.value.trim();
    const apiSecret = $('api-secret')?.value.trim();
    const proxyUrl = $('proxy-url')?.value.trim();

    if (!apiKey) {
      showToast('API klíč je povinný.', 'error');
      return;
    }

    saveCredentials(apiKey, apiSecret, proxyUrl);
    applyCredentials({ apiKey, apiSecret });
    hideOnboarding();
    showApp();
    initCharts();
    setPerformanceChartLoading(true);
    showLoadingSkeleton(true);
    await fetchAndRender();
    startAutoRefresh();
  });

  // Nastavení modal
  $('settings-btn')?.addEventListener('click', () => {
    const creds = loadCredentials();
    if ($('settings-api-key')) $('settings-api-key').value = creds?.apiKey ?? '';
    if ($('settings-api-secret')) $('settings-api-secret').value = creds?.apiSecret ?? '';
    if ($('settings-proxy-url')) $('settings-proxy-url').value = localStorage.getItem(LS_PROXY) ?? '';
    $('settings-modal')?.classList.remove('hidden');
  });

  $('close-settings')?.addEventListener('click', () => {
    $('settings-modal')?.classList.add('hidden');
    $('settings-btn')?.classList.remove('pulse');
  });

  $('settings-modal')?.addEventListener('click', (e) => {
    if (e.target === $('settings-modal')) $('settings-modal')?.classList.add('hidden');
  });

  $('settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const apiKey = $('settings-api-key')?.value.trim();
    const apiSecret = $('settings-api-secret')?.value.trim();
    const proxyUrl = $('settings-proxy-url')?.value.trim();

    saveCredentials(apiKey, apiSecret, proxyUrl);
    applyCredentials({ apiKey, apiSecret });
    $('settings-modal')?.classList.add('hidden');
    $('settings-btn')?.classList.remove('pulse');
    showToast('Nastavení uloženo. Obnovuji data...', 'success', 3000);
    await fetchAndRender();
  });

  // Smazání dat
  $('clear-data-btn')?.addEventListener('click', () => {
    if (!confirm('Opravdu smazat všechna uložená data a přihlašovací údaje?')) return;
    localStorage.clear();
    location.reload();
  });

  // Ruční refresh
  $('refresh-btn')?.addEventListener('click', () => {
    fetchAndRender();
  });

  // ETF překryv
  $('refresh-etf-btn')?.addEventListener('click', loadETFOverlap);

  // Vyhledávání v tabulce
  $('positions-search')?.addEventListener('input', () => {
    // Trigger re-render tabulky (updatePositionsTable zavolá render interně)
    updatePositionsTable(state.positions, state.currency);
  });

  // Přepínač periody grafu
  document.querySelectorAll('.period-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.period-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const period = btn.dataset.period;
      const { history, currentValue } = filterHistoryByPeriod(state.orders, state.positions, period);
      updatePerformanceChart(history, currentValue, [], 'CZK');
    });
  });

  // Online/offline události
  window.addEventListener('online', () => {
    setOfflineBadge(false);
    showToast('Připojení obnoveno. Aktualizuji data...', 'success', 3000);
    fetchAndRender();
  });

  window.addEventListener('offline', () => {
    setOfflineBadge(true);
    showToast('Jste offline. Zobrazuji poslední uložená data.', 'warning', 0);
  });

  // Spuštění
  init();
});

function filterHistoryByPeriod(orders, positions, period) {
  const { history, currentValue } = buildPortfolioHistory(orders, state.accountCash);
  if (!history.length) return { history, currentValue };

  const now = new Date();
  const firstDate = new Date(history[0].date);
  const cutoff = {
    '1M': new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()),
    '3M': new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()),
    '6M': new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()),
    '1Y': new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()),
    'ALL': firstDate,
  }[period] ?? firstDate;

  // Pokud cutoff předchází prvnímu skutečnému příkazu, začneme od prvního příkazu
  const effectiveCutoff = cutoff < firstDate ? firstDate : cutoff;

  // Mapa kumulativně investovaných hodnot po dnech
  const dataMap = new Map(history.map((p) => [p.date, p.value]));

  // Najdeme poslední známou hodnotu před effectiveCutoff (pro carry-forward)
  let lastKnownValue = null;
  for (const [date, value] of [...dataMap.entries()].sort()) {
    if (date < effectiveCutoff.toISOString().split('T')[0]) lastKnownValue = value;
    else break;
  }

  // Generuj všechny dny od effectiveCutoff do dnes s carry-forward hodnotou
  const result = [];
  const cursor = new Date(effectiveCutoff);
  const todayStr = now.toISOString().split('T')[0];
  while (cursor.toISOString().split('T')[0] <= todayStr) {
    const dateStr = cursor.toISOString().split('T')[0];
    if (dataMap.has(dateStr)) lastKnownValue = dataMap.get(dateStr);
    result.push({ date: dateStr, value: lastKnownValue });
    cursor.setDate(cursor.getDate() + 1);
  }

  return { history: result, currentValue };
}

