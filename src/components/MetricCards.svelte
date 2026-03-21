<script>
  import { accountCash, currency, totalValue, totalInvested, totalReturn, totalReturnPct, dividends, isLoading } from '../stores/portfolio.js';
  import { formatCurrency } from '../lib/format.js';
  import InfoTooltip from './InfoTooltip.svelte';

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
    <div class="metric-label">
      Hodnota portfolia
      <InfoTooltip text="Aktuální tržní hodnota všech otevřených pozic bez volné hotovosti. Počítáno jako celková hodnota účtu minus nevyužitá hotovost." />
    </div>
    <div class="metric-value" class:skeleton={$isLoading}>{$isLoading ? '' : formatCurrency($totalValue, $currency)}</div>
    <div class="metric-change">Celkem vč. hotovosti: {formatCurrency($accountCash?.total ?? 0, $currency)}</div>
    <div class="metric-change">Hotovost: {formatCurrency($accountCash?.free ?? 0, $currency)}</div>
  </div>

  <!-- Celkový výnos -->
  <div class="metric-card">
    <div class="metric-label">
      Celkový výnos
      <InfoTooltip text="Součet nerealizovaného zisku/ztráty (otevřené pozice) a realizovaného zisku/ztráty (uzavřené pozice) v {$currency}. Zahrnuje i měnový dopad EUR/CZK." />
    </div>
    <div class="metric-value {retClass}" class:skeleton={$isLoading}>
      {$isLoading ? '' : `${retSign}${formatCurrency($totalReturn, $currency)}`}
    </div>
    <div class="metric-change {retClass}">
      {retSign}{$totalReturnPct.toFixed(2)} % z investované částky
    </div>
  </div>

  <!-- Investováno -->
  <div class="metric-card">
    <div class="metric-label">
      Investováno
      <InfoTooltip text="Celková částka vložená do nákupu cenných papírů od začátku investování. Nezahrnuje volnou hotovost na účtu." />
    </div>
    <div class="metric-value" class:skeleton={$isLoading}>{$isLoading ? '' : formatCurrency($totalInvested, $currency)}</div>
  </div>

  <!-- Dividendy YTD -->
  <div class="metric-card">
    <div class="metric-label">
      Dividendy (YTD)
      <InfoTooltip text="Dividendy přijaté v aktuálním kalendářním roce (Year To Date). Dividendy jsou pasivní příjem vyplácený společnostmi svým akcionářům." />
    </div>
    <div class="metric-value" class:skeleton={$isLoading}>{$isLoading ? '' : formatCurrency(dividendsYTD, $currency)}</div>
    <div class="metric-change">{$dividends.length} vyplacení celkem</div>
  </div>
</div>
