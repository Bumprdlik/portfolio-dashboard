<script>
  import { positions } from '../stores/portfolio.js';
  import { showToast } from '../stores/toasts.js';
  import { fetchAllETFHoldings, calculateOverlap, ETF_CATALOG } from '../lib/etf.js';

  let overlapData = [];
  let loading = false;

  async function loadOverlap() {
    loading = true;
    try {
      const etfMap = await fetchAllETFHoldings($positions);
      overlapData = calculateOverlap($positions, etfMap);
      const knownEtf = $positions.some((p) => ETF_CATALOG[p.ticker?.toUpperCase()]);
      if (!etfMap.size) {
        showToast(knownEtf
          ? 'Žádná ETF data nebyla načtena. Nastavte CORS proxy.'
          : 'Portfolio neobsahuje žádné ETF z katalogu (IWDA, CSPX, EQQQ…).',
          'warning', 5000);
      } else {
        showToast(`ETF data načtena pro ${etfMap.size} fondů.`, 'success', 3000);
      }
    } catch (err) {
      showToast(`Chyba ETF: ${err.message}`, 'error', 5000);
    } finally {
      loading = false;
    }
  }

  $: maxPct = overlapData[0]?.totalPct ?? 1;
</script>

<section class="card">
  <div class="section-header">
    <h3>ETF překryv</h3>
    <button class="btn-secondary" on:click={loadOverlap} disabled={loading}>
      {loading ? 'Načítám…' : 'Obnovit ETF data'}
    </button>
  </div>

  <div class="table-wrapper">
    <table>
      <thead>
        <tr>
          <th>Akcie</th>
          <th class="num">Přímá pozice</th>
          <th class="num">Přes ETF</th>
          <th class="num">Celkem</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#if overlapData.length === 0}
          <tr>
            <td colspan="5" class="empty-state">
              Žádná ETF data. Nastavte CORS proxy a klikněte „Obnovit ETF data".
            </td>
          </tr>
        {:else}
          {#each overlapData.slice(0, 50) as row}
            {@const directW = (row.directPct / maxPct) * 100}
            {@const etfW    = (row.etfPct / maxPct) * 100}
            {@const tooltip = row.etfBreakdown.map((b) => `${b.etfTicker}: ${(b.weight * 100).toFixed(2)} %`).join('\n')}
            <tr>
              <td>
                <span class="ticker-badge">{row.ticker}</span>
                <span class="name-secondary">{row.name}</span>
              </td>
              <td class="num">{row.directPct > 0 ? `${row.directPct.toFixed(2)} %` : '—'}</td>
              <td class="num" title={tooltip}>{row.etfPct > 0 ? `${row.etfPct.toFixed(2)} %` : '—'}</td>
              <td class="num bold">{row.totalPct.toFixed(2)} %</td>
              <td class="weight-cell">
                <div class="progress-bar overlap-bar">
                  <div class="progress-fill direct-fill" style="width:{directW.toFixed(1)}%"></div>
                  <div class="progress-fill etf-fill" style="width:{etfW.toFixed(1)}%; left:{directW.toFixed(1)}%"></div>
                </div>
              </td>
            </tr>
          {/each}
        {/if}
      </tbody>
    </table>
  </div>
</section>

<style>
  .section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }
</style>
