<script>
  import { onMount, onDestroy } from 'svelte';
  import {
    positions, accountCash, accountInfo, orders, dividends,
    isLoading, isOffline, lastUpdate, currency,
  } from './stores/portfolio.js';
  import { showToast } from './stores/toasts.js';
  import {
    setCredentials, setProxyUrl, getPortfolioPositions,
    getAccountInfo, getAccountCash, getAllOrders, getInstruments, getRateLimitInfo,
  } from './lib/api.js';

  import MetricCards      from './components/MetricCards.svelte';
  import PerformanceChart from './components/PerformanceChart.svelte';
  import PositionsTable   from './components/PositionsTable.svelte';
  import ETFOverlapTable  from './components/ETFOverlapTable.svelte';
  import OnboardingModal  from './components/OnboardingModal.svelte';
  import SettingsModal    from './components/SettingsModal.svelte';
  import ToastContainer   from './components/ToastContainer.svelte';

  const REFRESH_MS = 60_000;
  const LS_CREDS   = 'p212_credentials';
  const LS_PROXY   = 'p212_proxy_url';
  const LS_CACHE   = 'p212_data_cache';
  const LS_THEME   = 'p212_theme';

  let hasCredentials = false;
  let settingsOpen   = false;
  let refreshTimer;

  // ── Tema ──────────────────────────────────────────────────────────────────────

  let theme = localStorage.getItem(LS_THEME) ?? 'dark';
  $: document.documentElement.setAttribute('data-theme', theme);
  $: localStorage.setItem(LS_THEME, theme);

  function toggleTheme() {
    theme = theme === 'dark' ? 'light' : 'dark';
  }

  // ── Přihlašovací údaje ────────────────────────────────────────────────────────

  function loadAndApplyCreds() {
    try {
      const raw = localStorage.getItem(LS_CREDS);
      if (!raw) return false;
      const { apiKey, apiSecret } = JSON.parse(raw);
      if (!apiKey) return false;
      setCredentials(apiKey, apiSecret ?? '');
      setProxyUrl(localStorage.getItem(LS_PROXY) ?? '');
      return true;
    } catch { return false; }
  }

  // ── Fetch dat ─────────────────────────────────────────────────────────────────

  function normalizePositions(raw) {
    return raw.map((pos) => ({
      ...pos,
      currentValue: (pos.quantity ?? 0) * (pos.currentPrice ?? 0),
      totalPpl:     (pos.ppl ?? 0) + (pos.fxPpl ?? 0),
      fullName:     pos.fullName ?? pos.ticker ?? '',
      currencyCode: pos.currencyCode ?? 'EUR',
    }));
  }

  async function fetchAll() {
    if ($isLoading) return;
    isLoading.set(true);

    try {
      const [posRes, infoRes, cashRes] = await Promise.allSettled([
        getPortfolioPositions(),
        getAccountInfo(),
        getAccountCash(),
      ]);

      if (posRes.status  === 'fulfilled') positions.set(normalizePositions(posRes.value.data ?? []));
      if (infoRes.status === 'fulfilled') accountInfo.set(infoRes.value.data);
      if (cashRes.status === 'fulfilled') accountCash.set(cashRes.value.data);

      const offline = [posRes, infoRes].some((r) => r.status === 'fulfilled' && r.value.isOffline);
      isOffline.set(offline);
      if (offline) showToast('Zobrazuji offline data z cache.', 'warning', 4000);

      lastUpdate.set(Date.now());
      cacheData();
      fetchSecondary();

    } catch (err) {
      handleError(err);
    } finally {
      isLoading.set(false);
    }
  }

  async function fetchSecondary() {
    try {
      const [instrRes, ordersRes] = await Promise.allSettled([getInstruments(), getAllOrders()]);

      if (instrRes.status === 'fulfilled' && instrRes.value?.length) {
        const map = Object.fromEntries(instrRes.value.map((i) => [i.ticker, i]));
        positions.update((ps) => ps.map((pos) => {
          const meta = map[pos.ticker];
          return meta ? { ...pos, fullName: meta.name ?? meta.shortName ?? pos.fullName } : pos;
        }));
      }

      if (ordersRes.status === 'fulfilled') orders.set(ordersRes.value);
      cacheData();

    } catch { /* sekundární chyby ignorujeme */ }
  }

  function handleError(err) {
    console.error('[App] Chyba:', err);
    const code = err.code;
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') {
      showToast(`${err.message} Otevřete nastavení.`, 'error', 8000);
      settingsOpen = true;
    } else if (code === 'RATE_LIMIT') {
      const { reset } = getRateLimitInfo();
      const wait = reset ? Math.ceil((reset - Date.now()) / 1000) : 5;
      showToast(`Rate limit. Zkouším za ${wait} s.`, 'warning', 5000);
      setTimeout(fetchAll, wait * 1000 + 500);
    } else if (err.message?.includes('CORS') || err.message?.includes('Failed to fetch')) {
      showToast('CORS chyba. Nastavte Cloudflare Worker proxy v nastavení.', 'error', 10000);
    } else {
      showToast(`Chyba: ${err.message}`, 'error', 6000);
    }
  }

  // ── Cache ─────────────────────────────────────────────────────────────────────

  function cacheData() {
    try {
      localStorage.setItem(LS_CACHE, JSON.stringify({
        positions: $positions,
        accountInfo: $accountInfo,
        accountCash: $accountCash,
        orders: $orders,
        dividends: $dividends,
        lastUpdate: $lastUpdate,
      }));
    } catch { /* QuotaExceededError */ }
  }

  function loadCache() {
    try {
      const raw = localStorage.getItem(LS_CACHE);
      if (!raw) return;
      const c = JSON.parse(raw);
      if (c.positions)   positions.set(c.positions);
      if (c.accountInfo) accountInfo.set(c.accountInfo);
      if (c.accountCash) accountCash.set(c.accountCash);
      if (c.orders)      orders.set(c.orders);
      if (c.dividends)   dividends.set(c.dividends);
      if (c.lastUpdate)  lastUpdate.set(c.lastUpdate);
    } catch { /* ignorujeme */ }
  }

  // ── Last update badge ─────────────────────────────────────────────────────────

  $: lastUpdateText = $lastUpdate
    ? `Aktualizováno: ${new Date($lastUpdate).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}`
    : '';

  // ── Init ──────────────────────────────────────────────────────────────────────

  onMount(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        showToast('Aplikace aktualizována. Obnovuji…', 'info');
        setTimeout(() => location.reload(), 1500);
      });
    }

    hasCredentials = loadAndApplyCreds();
    if (!hasCredentials) return;

    loadCache();
    fetchAll();
    refreshTimer = setInterval(fetchAll, REFRESH_MS);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
  });

  onDestroy(() => {
    clearInterval(refreshTimer);
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  });

  function handleOnline()  { isOffline.set(false); showToast('Připojení obnoveno.', 'success', 3000); fetchAll(); }
  function handleOffline() { isOffline.set(true);  showToast('Jste offline.', 'warning', 0); }

  function onOnboardingSuccess() {
    hasCredentials = true;
    fetchAll();
    refreshTimer = setInterval(fetchAll, REFRESH_MS);
  }
</script>

<svelte:head>
  <title>Portfolio 212</title>
</svelte:head>

{#if !hasCredentials}
  <OnboardingModal onSuccess={onOnboardingSuccess} />
{:else}
  <div id="app">
    <!-- Header -->
    <header class="app-header">
      <div class="header-left">
        <h1>Portfolio 212</h1>
        {#if lastUpdateText}
          <span class="last-update">{lastUpdateText}</span>
        {/if}
      </div>
      <div class="header-right">
        {#if $isOffline}
          <span class="badge badge-warning">Offline</span>
        {/if}
        <button class="btn-icon" on:click={fetchAll} disabled={$isLoading} title="Obnovit data" aria-label="Obnovit">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class:spinning={$isLoading}>
            <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
          </svg>
        </button>
        <button class="btn-icon" on:click={toggleTheme} title="Přepnout téma" aria-label="Téma">
          {#if theme === 'dark'}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          {/if}
        </button>
        <button class="btn-icon" on:click={() => settingsOpen = true} title="Nastavení" aria-label="Nastavení">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </button>
      </div>
    </header>

    <div class="app-content">
      <MetricCards />
      <PerformanceChart />
      <PositionsTable />
      <ETFOverlapTable />
    </div>
  </div>
{/if}

<SettingsModal bind:open={settingsOpen} onSave={fetchAll} />
<ToastContainer />

<style>
  .spinning { animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
