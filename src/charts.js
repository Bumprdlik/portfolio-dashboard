/**
 * charts.js – inicializace a aktualizace Chart.js grafů + tabulky pozic.
 * Vyžaduje Chart.js 4.x načtený přes CDN (chart.umd.min.js).
 */

// ── Paleta barev ──────────────────────────────────────────────────────────────

const PALETTE = [
  '#4facfe', '#00f2fe', '#43e97b', '#f5a623', '#e94560',
  '#b956ef', '#ff6b6b', '#4ecdc4', '#ffd166', '#06d6a0',
  '#118ab2', '#ef476f', '#ffc8a2', '#84dcc6', '#a5ffd6',
];

function getColor(idx) {
  return PALETTE[idx % PALETTE.length];
}

function paletteN(n) {
  return Array.from({ length: n }, (_, i) => getColor(i));
}

// ── Globální Chart.js konfigurace ─────────────────────────────────────────────

const isDark = () => document.documentElement.getAttribute('data-theme') !== 'light';

function getGridColor() { return isDark() ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)'; }
function getTextColor() { return isDark() ? '#8888aa' : '#555577'; }
function getLabelColor() { return isDark() ? '#e8e8f0' : '#1a1a2e'; }

const baseFont = { family: "'Inter', -apple-system, sans-serif", size: 12 };

// ── Registry grafů ────────────────────────────────────────────────────────────

const charts = {};

function destroyChart(id) {
  if (charts[id]) {
    charts[id].destroy();
    delete charts[id];
  }
}

// ── Plugin: svislý konektor P&L ──────────────────────────────────────────────

const pnlConnectorPlugin = {
  id: 'pnlConnector',
  afterDatasetsDraw(chart) {
    const opts = chart.options.plugins?.pnlConnector;
    if (!opts?.enabled || opts.investedValue == null || opts.portfolioValue == null) return;

    const { ctx, scales, data } = chart;
    const xScale = scales.x;
    const yScale = scales.y;
    const lastIdx = data.labels.length - 1;
    if (lastIdx < 0) return;

    const xPos = xScale.getPixelForValue(data.labels[lastIdx]);
    const yInvested = yScale.getPixelForValue(opts.investedValue);
    const yPortfolio = yScale.getPixelForValue(opts.portfolioValue);
    const pnl = opts.portfolioValue - opts.investedValue;
    const color = pnl >= 0 ? '#43e97b' : '#e94560';

    ctx.save();

    // Svislá čárkovaná linka
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = color + 'bb';
    ctx.lineWidth = 1.5;
    ctx.moveTo(xPos, Math.min(yInvested, yPortfolio));
    ctx.lineTo(xPos, Math.max(yInvested, yPortfolio));
    ctx.stroke();

    // P&L label uprostřed linky
    const sign = pnl >= 0 ? '+' : '';
    const label = `${sign}${formatCurrencyShort(pnl)} CZK`;
    ctx.setLineDash([]);
    ctx.font = "bold 11px 'Inter', -apple-system, sans-serif";
    ctx.fillStyle = color;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, xPos - 8, (yInvested + yPortfolio) / 2);

    ctx.restore();
  },
};

// ── Výkonnostní line chart ────────────────────────────────────────────────────

export function initPerformanceChart() {
  const ctx = document.getElementById('performance-chart')?.getContext('2d');
  if (!ctx) return;
  destroyChart('performance');

  charts.performance = new Chart(ctx, {
    type: 'line',
    plugins: [pnlConnectorPlugin],
    data: { labels: [], datasets: [] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          labels: { color: getLabelColor(), font: baseFont, usePointStyle: true, pointStyleWidth: 8 },
        },
        tooltip: {
          backgroundColor: isDark() ? '#1e2138' : '#fff',
          titleColor: getLabelColor(),
          bodyColor: getTextColor(),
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
          grid: { color: getGridColor() },
          ticks: { color: getTextColor(), font: baseFont, maxTicksLimit: 8 },
        },
        y: {
          grid: { color: getGridColor() },
          ticks: {
            color: getTextColor(),
            font: baseFont,
            callback: (v) => formatCurrencyShort(v),
          },
        },
        yRight: {
          type: 'linear',
          position: 'right',
          grid: { drawOnChartArea: false },
          ticks: {
            color: getTextColor(),
            font: baseFont,
            callback: (v) => `${v.toFixed(1)} %`,
          },
        },
      },
    },
  });
}

/**
 * @param {Array<{date: string, value: number}>} portfolioHistory - kumulativně investované CZK
 * @param {number} currentValue - skutečná hodnota portfolia dnes (CZK)
 * @param {Array<{date: string, value: number}>} benchmarkHistory - S&P 500
 * @param {string} currency
 */
export function updatePerformanceChart(portfolioHistory, currentValue = 0, benchmarkHistory = [], currency = 'CZK') {
  const chart = charts.performance;
  if (!chart) return;

  const labels = portfolioHistory.map((p) => formatDateShort(p.date));

  // Normalizujeme benchmark na procentuální změnu od začátku
  const normalize = (arr) => {
    if (!arr.length) return [];
    const base = arr.find((p) => p.value != null)?.value;
    if (!base) return arr.map(() => null);
    return arr.map((p) => (p.value != null ? ((p.value - base) / base) * 100 : null));
  };

  const benchmarkPct = normalize(benchmarkHistory);

  const lastInvestedValue = portfolioHistory.length > 0
    ? (portfolioHistory[portfolioHistory.length - 1].value ?? 0)
    : 0;
  const pnl = currentValue - lastInvestedValue;
  const pnlColor = pnl >= 0 ? '#43e97b' : '#e94560';

  // Hodnota portfolia: linie od prvního dne (hodnota = investováno) do dnešního dne (aktuální hodnota)
  const firstNonNullIdx = portfolioHistory.findIndex((p) => p.value != null);
  const currentValueData = portfolioHistory.map((_, i) => {
    if (i === firstNonNullIdx) return portfolioHistory[firstNonNullIdx].value;
    if (i === portfolioHistory.length - 1) return currentValue;
    return null;
  });

  // Nastavení P&L connector pluginu
  chart.options.plugins.pnlConnector = {
    enabled: currentValue > 0 && lastInvestedValue > 0,
    investedValue: lastInvestedValue,
    portfolioValue: currentValue,
  };

  chart.options.scales.yRight.display = benchmarkPct.length > 0;

  chart.data.labels = labels;
  chart.data.datasets = [
    {
      label: `Investováno (${currency})`,
      data: portfolioHistory.map((p) => p.value),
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
    ...(currentValue > 0
      ? [{
          label: `Hodnota portfolia dnes (${currency})`,
          data: currentValueData,
          borderColor: pnlColor,
          backgroundColor: pnlColor,
          borderWidth: 2,
          pointRadius: portfolioHistory.map((_, i) =>
            i === firstNonNullIdx || i === portfolioHistory.length - 1 ? 7 : 0
          ),
          pointHoverRadius: 10,
          pointBorderColor: isDark() ? '#1a1d2e' : '#ffffff',
          pointBorderWidth: 2,
          pointStyle: 'circle',
          tension: 0,
          fill: false,
          spanGaps: true,
          yAxisID: 'y',
        }]
      : []),
    ...(benchmarkPct.length
      ? [{
          label: 'S&P 500 %',
          data: benchmarkPct,
          borderColor: '#f5a623',
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.3,
          yAxisID: 'yRight',
        }]
      : []),
  ];

  chart.update('active');
}

function createGradient(ctx, area, color) {
  if (!area) return `${color}33`;
  const grad = ctx.createLinearGradient(0, area.top, 0, area.bottom);
  grad.addColorStop(0, `${color}55`);
  grad.addColorStop(1, `${color}00`);
  return grad;
}



// ── Tabulka pozic ─────────────────────────────────────────────────────────────

let _positionsData = [];
let _sortKey = 'currentValue';
let _sortDir = -1;

/**
 * @param {Array} positions - T212 pozice
 * @param {string} currency
 */
export function updatePositionsTable(positions, currency = 'EUR') {
  _positionsData = positions;
  renderPositionsTable(currency);
}

function renderPositionsTable(currency = 'EUR') {
  const tbody = document.getElementById('positions-tbody');
  if (!tbody) return;

  const maxValue = Math.max(..._positionsData.map((p) => p.currentValue ?? 0), 1);
  const sorted = [..._positionsData].sort((a, b) =>
    _sortDir * compare(a[_sortKey], b[_sortKey])
  );
  const searchTerm = document.getElementById('positions-search')?.value?.toLowerCase() ?? '';
  const filtered = searchTerm
    ? sorted.filter((p) =>
        p.ticker?.toLowerCase().includes(searchTerm) ||
        p.fullName?.toLowerCase().includes(searchTerm)
      )
    : sorted;

  const totalValue = _positionsData.reduce((s, p) => s + (p.currentValue ?? 0), 0);

  tbody.innerHTML = filtered
    .map((pos) => {
      // T212 vrací ppl (profit/loss) přímo; fallback na ruční výpočet
      const plAbs = pos.ppl ?? ((pos.currentValue ?? 0) - (pos.averagePrice ?? 0) * (pos.quantity ?? 0));
      const plPct = pos.averagePrice && pos.currentPrice
        ? ((pos.currentPrice - pos.averagePrice) / pos.averagePrice) * 100
        : 0;
      const weight = totalValue > 0 ? ((pos.currentValue ?? 0) / totalValue) * 100 : 0;
      const barWidth = totalValue > 0 ? ((pos.currentValue ?? 0) / maxValue) * 100 : 0;
      const plClass = plAbs >= 0 ? 'positive' : 'negative';

      return `
        <tr>
          <td><span class="ticker-badge">${esc(pos.ticker ?? '')}</span></td>
          <td class="name-cell" title="${esc(pos.fullName ?? pos.ticker ?? '')}">
            ${esc(pos.fullName ?? pos.ticker ?? '')}
          </td>
          <td class="num">${formatNum(pos.quantity ?? 0, 4)}</td>
          <td class="num">${formatCurrency(pos.currentPrice ?? 0, pos.currencyCode ?? 'EUR')}</td>
          <td class="num bold">${formatCurrency(pos.currentValue ?? 0, pos.currencyCode ?? 'EUR')}</td>
          <td class="num ${plClass}">${plAbs >= 0 ? '+' : ''}${formatCurrency(plAbs, 'CZK')}</td>
          <td class="num ${plClass}">${plAbs >= 0 ? '+' : ''}${plPct.toFixed(2)} %</td>
          <td class="weight-cell">
            <span class="weight-pct">${weight.toFixed(1)} %</span>
            <div class="progress-bar"><div class="progress-fill" style="width:${barWidth.toFixed(1)}%"></div></div>
          </td>
        </tr>`;
    })
    .join('');

  // Sortovatelné hlavičky
  setupTableSort(currency);
}

function setupTableSort(currency) {
  const thead = document.querySelector('#positions-table thead');
  if (!thead || thead.dataset.sortBound) return;
  thead.dataset.sortBound = 'true';

  const sortKeys = [null, 'fullName', 'quantity', 'currentPrice', 'currentValue', null, null, 'currentValue'];

  thead.querySelectorAll('th').forEach((th, i) => {
    if (!sortKeys[i]) return;
    th.style.cursor = 'pointer';
    th.addEventListener('click', () => {
      if (_sortKey === sortKeys[i]) {
        _sortDir *= -1;
      } else {
        _sortKey = sortKeys[i];
        _sortDir = -1;
      }
      renderPositionsTable(currency);
    });
  });
}

// ── ETF Overlap tabulka ───────────────────────────────────────────────────────

export function updateETFOverlapTable(overlapData) {
  const tbody = document.getElementById('etf-overlap-tbody');
  if (!tbody) return;

  if (!overlapData.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Žádná ETF data. Nastavte CORS proxy a klikněte "Obnovit ETF data".</td></tr>';
    return;
  }

  const maxPct = overlapData[0]?.totalPct ?? 1;

  tbody.innerHTML = overlapData
    .slice(0, 50) // zobrazíme top 50
    .map((row) => {
      const barWidth = (row.totalPct / maxPct) * 100;
      const etfTooltip = row.etfBreakdown
        .map((b) => `${b.etfTicker}: ${(b.weight * 100).toFixed(2)} %`)
        .join('\n');

      return `
        <tr>
          <td>
            <span class="ticker-badge">${esc(row.ticker)}</span>
            <span class="name-secondary">${esc(row.name)}</span>
          </td>
          <td class="num">${row.directPct > 0 ? `${row.directPct.toFixed(2)} %` : '—'}</td>
          <td class="num" title="${esc(etfTooltip)}">${row.etfPct > 0 ? `${row.etfPct.toFixed(2)} %` : '—'}</td>
          <td class="num bold">${row.totalPct.toFixed(2)} %</td>
          <td class="weight-cell">
            <div class="progress-bar overlap-bar">
              <div class="progress-fill direct-fill" style="width:${((row.directPct / maxPct) * 100).toFixed(1)}%"></div>
              <div class="progress-fill etf-fill" style="width:${((row.etfPct / maxPct) * 100).toFixed(1)}%; left:${((row.directPct / maxPct) * 100).toFixed(1)}%"></div>
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

// ── Inicializace všech grafů ──────────────────────────────────────────────────

export function initCharts() {
  initPerformanceChart();
}

export function setPerformanceChartLoading(loading) {
  const el = document.getElementById('performance-chart-loading');
  if (!el) return;
  el.classList.toggle('hidden', !loading);
  el.closest('.chart-container')?.classList.toggle('is-loading', loading);
}

// Znovu inicializuje grafy po změně tématu
export function reinitCharts() {
  initCharts();
}

// ── Utility funkce ────────────────────────────────────────────────────────────

function compare(a, b) {
  if (a == null) return -1;
  if (b == null) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatCurrency(value, currency = 'EUR') {
  if (isNaN(value)) return '—';
  return new Intl.NumberFormat('cs-CZ', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCurrencyShort(value) {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(0)} k`;
  return value.toFixed(0);
}

function formatNum(value, decimals = 2) {
  return new Intl.NumberFormat('cs-CZ', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

function formatDateShort(dateStr) {
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'short' });
}
