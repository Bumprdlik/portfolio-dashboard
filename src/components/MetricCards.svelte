<script>
  import { accountCash, currency, totalValue, totalInvested, totalReturn, totalReturnPct, dividends } from '../stores/portfolio.js';
  import { formatCurrency } from '../lib/format.js';

  $: retSign    = $totalReturn >= 0 ? '+' : '';
  $: retClass   = $totalReturn >= 0 ? 'positive' : 'negative';

  $: dividendsYTD = (() => {
    const ytd = new Date().getFullYear();
    return $dividends
      .filter((d) => new Date(d.paidOn ?? d.date).getFullYear() === ytd)
      .reduce((s, d) => s + (d.amount ?? d.amountInEuro ?? 0), 0);
  })();
</script>

<div class="metrics-grid">
  <!-- Hodnota portfolia -->
  <div class="metric-card">
    <div class="metric-label">Hodnota portfolia</div>
    <div class="metric-value">{formatCurrency($totalValue, $currency)}</div>
    <div class="metric-change">
      Celkem vč. hotovosti: {formatCurrency($accountCash?.total ?? 0, $currency)}
    </div>
    <div class="metric-change">
      Hotovost: {formatCurrency($accountCash?.free ?? 0, $currency)}
    </div>
  </div>

  <!-- Celkový výnos -->
  <div class="metric-card">
    <div class="metric-label">Celkový výnos</div>
    <div class="metric-value {retClass}">
      {retSign}{formatCurrency($totalReturn, $currency)}
    </div>
    <div class="metric-change {retClass}">
      {retSign}{$totalReturnPct.toFixed(2)} %
    </div>
  </div>

  <!-- Investováno -->
  <div class="metric-card">
    <div class="metric-label">Investováno</div>
    <div class="metric-value">{formatCurrency($totalInvested, $currency)}</div>
  </div>

  <!-- Dividendy YTD -->
  <div class="metric-card">
    <div class="metric-label">Dividendy (YTD)</div>
    <div class="metric-value">{formatCurrency(dividendsYTD, $currency)}</div>
    <div class="metric-change">{$dividends.length} vyplacení celkem</div>
  </div>
</div>
