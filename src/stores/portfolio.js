import { writable, derived, get } from 'svelte/store';

// ── Primární data ──────────────────────────────────────────────────────────────

export const positions   = writable([]);
export const accountCash = writable(null);
export const accountInfo = writable(null);
export const orders      = writable([]);
export const dividends   = writable([]);
export const isLoading   = writable(false);
export const isOffline   = writable(false);
export const lastUpdate  = writable(null);
export const chartPeriod = writable('ALL');

// ── Odvozené hodnoty ───────────────────────────────────────────────────────────

export const currency = derived(accountInfo, ($a) => $a?.currencyCode ?? 'CZK');

export const totalValue = derived(accountCash, ($c) =>
  $c ? $c.total - ($c.free ?? 0) : 0
);

export const totalInvested = derived(accountCash, ($c) => $c?.invested ?? 0);

export const totalReturn = derived(accountCash, ($c) =>
  ($c?.ppl ?? 0) + ($c?.result ?? 0)
);

export const totalReturnPct = derived(
  [totalReturn, totalInvested],
  ([$r, $i]) => ($i > 0 ? ($r / $i) * 100 : 0)
);

// ── Portfolio history (pro graf) ───────────────────────────────────────────────

export const portfolioHistory = derived(
  [orders, accountCash, chartPeriod],
  ([$orders, $accountCash, $period]) => buildAndFilterHistory($orders, $accountCash, $period)
);

function buildAndFilterHistory(allOrders, accountCash, period) {
  const currentValue = accountCash?.total != null
    ? accountCash.total - (accountCash.free ?? 0)
    : 0;

  if (!allOrders.length) return { history: [], currentValue };

  // Kumulativní investice po dnech z orders
  const dayMap = new Map();
  for (const order of allOrders) {
    const date = (order.fill?.filledAt ?? order.order?.createdAt ?? '').split('T')[0];
    if (!date) continue;
    const czk = Math.abs(order.fill?.walletImpact?.netValue ?? order.order?.filledValue ?? 0);
    const side = order.order?.side ?? 'BUY';
    dayMap.set(date, (dayMap.get(date) ?? 0) + (side === 'SELL' ? -czk : czk));
  }

  const sorted = [...dayMap.entries()].sort(([a], [b]) => a.localeCompare(b));
  let cumulative = 0;
  const fullHistory = sorted.map(([date, delta]) => {
    cumulative += delta;
    return { date, value: cumulative };
  });

  const today = new Date().toISOString().split('T')[0];
  if (fullHistory.length > 0 && fullHistory[fullHistory.length - 1].date !== today) {
    fullHistory.push({ date: today, value: cumulative });
  }

  if (period === 'ALL') return { history: fullHistory, currentValue };

  // Filtr periody s carry-forward
  const now = new Date();
  const firstDate = new Date(fullHistory[0].date);
  const cutoffMap = {
    '1M': new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()),
    '3M': new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()),
    '6M': new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()),
    '1Y': new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()),
  };
  const effectiveCutoff = (cutoffMap[period] ?? firstDate) < firstDate
    ? firstDate
    : (cutoffMap[period] ?? firstDate);

  const dataMap = new Map(fullHistory.map((p) => [p.date, p.value]));
  let lastKnown = null;
  for (const [date, value] of [...dataMap.entries()].sort()) {
    if (date < effectiveCutoff.toISOString().split('T')[0]) lastKnown = value;
    else break;
  }

  const result = [];
  const cursor = new Date(effectiveCutoff);
  while (cursor.toISOString().split('T')[0] <= today) {
    const dateStr = cursor.toISOString().split('T')[0];
    if (dataMap.has(dateStr)) lastKnown = dataMap.get(dateStr);
    result.push({ date: dateStr, value: lastKnown });
    cursor.setDate(cursor.getDate() + 1);
  }

  return { history: result, currentValue };
}
