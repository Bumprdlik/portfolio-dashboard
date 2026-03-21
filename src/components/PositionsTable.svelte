<script>
  import { positions, currency } from '../stores/portfolio.js';
  import { formatCurrency, formatNum, esc } from '../lib/format.js';

  let searchTerm = '';
  let sortKey = 'currentValue';
  let sortDir = -1;

  function sort(key) {
    if (sortKey === key) sortDir *= -1;
    else { sortKey = key; sortDir = -1; }
  }

  function compare(a, b) {
    if (a == null) return -1;
    if (b == null) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  $: totalValue = $positions.reduce((s, p) => s + (p.currentValue ?? 0), 0);
  $: maxValue   = Math.max(...$positions.map((p) => p.currentValue ?? 0), 1);

  $: filtered = [...$positions]
    .filter((p) => !searchTerm ||
      p.ticker?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.fullName?.toLowerCase().includes(searchTerm.toLowerCase())
    )
    .sort((a, b) => sortDir * compare(a[sortKey], b[sortKey]));

  const COLUMNS = [
    { label: 'Ticker',   key: null,           tooltip: 'Obchodní symbol (zkratka) akcie nebo ETF fondu.' },
    { label: 'Název',    key: 'fullName',      tooltip: 'Celý název společnosti nebo fondu.' },
    { label: 'Množství', key: 'quantity',      tooltip: 'Počet kusů nebo podílů, které vlastníte.' },
    { label: 'Cena',     key: 'currentPrice',  tooltip: 'Aktuální tržní cena jednoho kusu v EUR.' },
    { label: 'Hodnota',  key: 'currentValue',  tooltip: 'Aktuální tržní hodnota celé pozice (množství × cena) v EUR.' },
    { label: 'P&L',      key: null,            tooltip: 'Profit & Loss: nerealizovaný zisk nebo ztráta v CZK. Zahrnuje i měnový dopad EUR/CZK (fxPpl).' },
    { label: 'P&L %',    key: null,            tooltip: 'Procentuální zisk nebo ztráta oproti průměrné nákupní ceně.' },
    { label: 'Váha',     key: 'currentValue',  tooltip: 'Podíl této pozice na celkové hodnotě portfolia v procentech.' },
  ];
</script>

<section class="card">
  <div class="section-header">
    <h3>Pozice ({$positions.length})</h3>
    <input
      class="search-input"
      type="search"
      placeholder="Hledat ticker nebo název…"
      bind:value={searchTerm}
    />
  </div>

  <div class="table-wrapper">
    <table id="positions-table">
      <thead>
        <tr>
          {#each COLUMNS as col}
            <th
              class:sortable={col.key}
              on:click={() => col.key && sort(col.key)}
            >
              {col.label}
              {#if col.key === sortKey}
                <span class="sort-arrow">{sortDir === -1 ? '↓' : '↑'}</span>
              {/if}
              <span class="th-tooltip" data-tooltip={col.tooltip}>?</span>
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each filtered as pos}
          {@const plAbs = pos.ppl ?? ((pos.currentValue ?? 0) - (pos.averagePrice ?? 0) * (pos.quantity ?? 0))}
          {@const plPct = pos.averagePrice && pos.currentPrice
            ? ((pos.currentPrice - pos.averagePrice) / pos.averagePrice) * 100
            : 0}
          {@const weight   = totalValue > 0 ? ((pos.currentValue ?? 0) / totalValue) * 100 : 0}
          {@const barWidth = totalValue > 0 ? ((pos.currentValue ?? 0) / maxValue) * 100 : 0}
          {@const plClass  = plAbs >= 0 ? 'positive' : 'negative'}
          <tr>
            <td><span class="ticker-badge">{pos.ticker ?? ''}</span></td>
            <td class="name-cell" title={pos.fullName ?? pos.ticker ?? ''}>{pos.fullName ?? pos.ticker ?? ''}</td>
            <td class="num">{formatNum(pos.quantity ?? 0, 4)}</td>
            <td class="num">{formatCurrency(pos.currentPrice ?? 0, pos.currencyCode ?? 'EUR')}</td>
            <td class="num bold">{formatCurrency(pos.currentValue ?? 0, pos.currencyCode ?? 'EUR')}</td>
            <td class="num {plClass}">{plAbs >= 0 ? '+' : ''}{formatCurrency(plAbs, 'CZK')}</td>
            <td class="num {plClass}">{plAbs >= 0 ? '+' : ''}{plPct.toFixed(2)} %</td>
            <td class="weight-cell">
              <span class="weight-pct">{weight.toFixed(1)} %</span>
              <div class="progress-bar">
                <div class="progress-fill" style="width:{barWidth.toFixed(1)}%"></div>
              </div>
            </td>
          </tr>
        {/each}
        {#if filtered.length === 0}
          <tr><td colspan="8" class="empty-state">Žádné pozice nenalezeny.</td></tr>
        {/if}
      </tbody>
    </table>
  </div>
</section>

<style>
  .sortable { cursor: pointer; user-select: none; }
  .sort-arrow { margin-left: 4px; opacity: 0.7; }
  .search-input {
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--card-bg);
    color: var(--text);
    font-size: 0.85rem;
  }
  .section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
