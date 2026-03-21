<script>
  import { onMount, onDestroy } from 'svelte';
  import Chart from 'chart.js/auto';
  import { portfolioHistory, chartPeriod } from '../stores/portfolio.js';
  import { formatCurrency, formatCurrencyShort, formatDateShort } from '../lib/format.js';

  let canvas;
  let chart;

  const PERIODS = ['1M', '3M', '6M', '1Y', 'ALL'];

  // ── P&L connector plugin ──────────────────────────────────────────────────────
  const pnlConnectorPlugin = {
    id: 'pnlConnector',
    afterDatasetsDraw(chart) {
      const opts = chart.options.plugins?.pnlConnector;
      if (!opts?.enabled) return;
      const { ctx, scales, data } = chart;
      const lastIdx = data.labels.length - 1;
      if (lastIdx < 0) return;

      const xPos     = scales.x.getPixelForValue(data.labels[lastIdx]);
      const yInvest  = scales.y.getPixelForValue(opts.investedValue);
      const yPortf   = scales.y.getPixelForValue(opts.portfolioValue);
      const pnl      = opts.portfolioValue - opts.investedValue;
      const color    = pnl >= 0 ? '#43e97b' : '#e94560';

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = color + 'bb';
      ctx.lineWidth = 1.5;
      ctx.moveTo(xPos, Math.min(yInvest, yPortf));
      ctx.lineTo(xPos, Math.max(yInvest, yPortf));
      ctx.stroke();

      const sign  = pnl >= 0 ? '+' : '';
      const label = `${sign}${formatCurrencyShort(pnl)} CZK`;
      ctx.setLineDash([]);
      ctx.font = "bold 11px 'Inter', sans-serif";
      ctx.fillStyle = color;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, xPos - 8, (yInvest + yPortf) / 2);
      ctx.restore();
    },
  };

  // ── Pomocné ───────────────────────────────────────────────────────────────────
  const isDark = () => document.documentElement.getAttribute('data-theme') !== 'light';
  const gridColor  = () => isDark() ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
  const textColor  = () => isDark() ? '#8888aa' : '#555577';
  const labelColor = () => isDark() ? '#e8e8f0' : '#1a1a2e';
  const baseFont   = { family: "'Inter', -apple-system, sans-serif", size: 12 };

  function createGradient(ctx, area, color) {
    if (!area) return `${color}33`;
    const grad = ctx.createLinearGradient(0, area.top, 0, area.bottom);
    grad.addColorStop(0, `${color}55`);
    grad.addColorStop(1, `${color}00`);
    return grad;
  }

  // ── Init grafu ────────────────────────────────────────────────────────────────
  onMount(() => {
    chart = new Chart(canvas, {
      type: 'line',
      plugins: [pnlConnectorPlugin],
      data: { labels: [], datasets: [] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          pnlConnector: { enabled: false },
          legend: {
            labels: { color: labelColor(), font: baseFont, usePointStyle: true, pointStyleWidth: 8 },
          },
          tooltip: {
            backgroundColor: isDark() ? '#1e2138' : '#fff',
            titleColor: labelColor(),
            bodyColor: textColor(),
            borderColor: isDark() ? '#2d3561' : '#e0e4ef',
            borderWidth: 1,
            padding: 12,
            filter: (item) => item.parsed.y !== null,
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y, 'CZK')}`,
            },
          },
        },
        scales: {
          x: {
            grid: { color: gridColor() },
            ticks: { color: textColor(), font: baseFont, maxTicksLimit: 8 },
          },
          y: {
            grid: { color: gridColor() },
            ticks: {
              color: textColor(),
              font: baseFont,
              callback: (v) => formatCurrencyShort(v),
            },
          },
        },
      },
    });

    return () => chart?.destroy();
  });

  // ── Reaktivní update při změně dat ────────────────────────────────────────────
  $: if (chart && $portfolioHistory) updateChart($portfolioHistory);

  function updateChart({ history, currentValue }) {
    if (!history.length) return;

    const labels = history.map((p) => formatDateShort(p.date));
    const lastInvested = history[history.length - 1]?.value ?? 0;
    const pnl      = currentValue - lastInvested;
    const pnlColor = pnl >= 0 ? '#43e97b' : '#e94560';

    const firstNonNullIdx = history.findIndex((p) => p.value != null);
    const valueLineData   = history.map((_, i) => {
      if (i === firstNonNullIdx) return history[firstNonNullIdx].value;
      if (i === history.length - 1) return currentValue;
      return null;
    });

    chart.options.plugins.pnlConnector = {
      enabled: currentValue > 0 && lastInvested > 0,
      investedValue: lastInvested,
      portfolioValue: currentValue,
    };

    chart.data.labels = labels;
    chart.data.datasets = [
      {
        label: 'Investováno (CZK)',
        data: history.map((p) => p.value),
        borderColor: '#4facfe',
        backgroundColor: createGradient(chart.ctx, chart.chartArea, '#4facfe'),
        borderWidth: 2,
        borderDash: [5, 4],
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.3,
        fill: true,
        spanGaps: false,
        yAxisID: 'y',
      },
      ...(currentValue > 0 ? [{
        label: 'Hodnota portfolia dnes (CZK)',
        data: valueLineData,
        borderColor: pnlColor,
        backgroundColor: pnlColor,
        borderWidth: 2,
        pointRadius: history.map((_, i) =>
          i === firstNonNullIdx || i === history.length - 1 ? 7 : 0
        ),
        pointHoverRadius: 10,
        pointBorderColor: isDark() ? '#1a1d2e' : '#ffffff',
        pointBorderWidth: 2,
        tension: 0,
        fill: false,
        spanGaps: true,
        yAxisID: 'y',
      }] : []),
    ];

    chart.update('active');
  }
</script>

<section class="card">
  <div class="chart-header">
    <h3>Vývoj portfolia</h3>
    <div class="period-btns">
      {#each PERIODS as p}
        <button
          class="period-btn"
          class:active={$chartPeriod === p}
          on:click={() => chartPeriod.set(p)}
        >{p}</button>
      {/each}
    </div>
  </div>
  <div class="chart-container">
    <canvas bind:this={canvas} aria-label="Vývoj hodnoty portfolia v čase"></canvas>
  </div>
</section>

<style>
  .chart-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
