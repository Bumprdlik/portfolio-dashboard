/**
 * ETF modul – obohacení dat o složení ETF a výpočet překryvů.
 *
 * Načítá CSV soubory složení ETF z iShares / Vanguard přes CORS proxy.
 * Pokud proxy není nastavena, funkce gracefully selžou (vrátí prázdná data).
 */

import { PROXY_URL } from './api.js';

// ── Databáze ETF ──────────────────────────────────────────────────────────────
// Mapování tickerů na URL CSV se složením ETF.
// Přidejte vlastní ETF podle potřeby.

export const ETF_CATALOG = {
  // iShares UCITS ETF
  IWDA: 'https://www.ishares.com/uk/individual/en/products/251882/ISHARES_MSCI_WORLD_UCITS_ETF/fund/holdings.csv',
  CSPX: 'https://www.ishares.com/uk/individual/en/products/253743/ISHARES_SP500_UCITS_ETF/fund/holdings.csv',
  SWDA: 'https://www.ishares.com/uk/individual/en/products/251882/ISHARES_MSCI_WORLD_UCITS_ETF/fund/holdings.csv',
  IUSA: 'https://www.ishares.com/uk/individual/en/products/251900/ISHARES_SP500_UCITS_ETF_INC/fund/holdings.csv',
  EQQQ: 'https://www.ishares.com/uk/individual/en/products/251896/ISHARES_NASDAQ100_UCITS_ETF/fund/holdings.csv',
  IUSQ: 'https://www.ishares.com/uk/individual/en/products/264029/ISHARES_MSCI_ACWI_UCITS_ETF/fund/holdings.csv',
  SXRV: 'https://www.ishares.com/uk/individual/en/products/264040/ISHARES_MSCI_EM_UCITS_ETF/fund/holdings.csv',
  IQQQ: 'https://www.ishares.com/de/individual/de/products/251940/NASDAQ_100_UCITS_ETF_1/fund/holdings.csv',
  // Vanguard UCITS ETF
  VUSA: 'https://www.vanguard.co.uk/documents/portgroup/literature/fund-holdings-export.xlsx?portId=9505', // XLSX
  VWRL: 'https://www.vanguard.co.uk/documents/portgroup/literature/fund-holdings-export.xlsx?portId=9680',
  VEVE: 'https://www.vanguard.co.uk/documents/portgroup/literature/fund-holdings-export.xlsx?portId=9679',
  VFEM: 'https://www.vanguard.co.uk/documents/portgroup/literature/fund-holdings-export.xlsx?portId=9504',
  VWCE: 'https://www.vanguard.co.uk/documents/portgroup/literature/fund-holdings-export.xlsx?portId=9679',
  // SPDR
  SPYY: 'https://www.ssga.com/library-content/products/fund-data/etfs/emea/holdings/SPYY-fund-data.csv',
};

// ── Cache pro ETF data ────────────────────────────────────────────────────────

const _holdingsCache = new Map(); // ticker → { holdings, fetchedAt }
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hodin

// ── CSV parser ────────────────────────────────────────────────────────────────

/**
 * Parsuje iShares CSV formát.
 * iShares CSV začíná několika řádky metadat, pak blank řádkem a pak hlavičkou.
 * Formát: Name,Issuer,ISIN,Asset Class,Market Value,Weight (%),Notional Value,Shares,...
 */
function parseISharesCSV(csvText) {
  const lines = csvText.split('\n').map((l) => l.trim()).filter(Boolean);
  const holdings = [];

  // Najdeme řádek s hlavičkou (obsahuje "Name" nebo "Ticker")
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const lower = lines[i].toLowerCase();
    if (lower.includes('ticker') || (lower.includes('name') && lower.includes('weight'))) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return holdings;

  const headers = parseCSVLine(lines[headerIdx]).map((h) => h.toLowerCase().trim());
  const tickerIdx = headers.findIndex((h) => h === 'ticker');
  const nameIdx = headers.findIndex((h) => h.includes('name'));
  const weightIdx = headers.findIndex((h) => h.includes('weight'));
  const sectorIdx = headers.findIndex((h) => h.includes('sector'));
  const countryIdx = headers.findIndex((h) => h.includes('location') || h.includes('country'));

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    if (cols.length < 2) continue;

    const ticker = tickerIdx >= 0 ? cols[tickerIdx]?.trim() : '';
    const name = nameIdx >= 0 ? cols[nameIdx]?.trim() : '';
    const weightStr = weightIdx >= 0 ? cols[weightIdx]?.replace('%', '').trim() : '0';
    const weight = parseFloat(weightStr) || 0;

    if (!name || weight === 0) continue;

    holdings.push({
      ticker: ticker || name,
      name,
      weight: weight / 100, // převedeme na desetinné číslo
      sector: sectorIdx >= 0 ? cols[sectorIdx]?.trim() : 'Unknown',
      country: countryIdx >= 0 ? cols[countryIdx]?.trim() : 'Unknown',
    });
  }

  return holdings.sort((a, b) => b.weight - a.weight);
}

/** Jednoduchý CSV parser zvládající uvozovky */
function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

// ── Veřejné funkce ────────────────────────────────────────────────────────────

/**
 * Načte složení ETF pro daný ticker.
 * Výsledek je cachován po dobu 24 hodin.
 *
 * @param {string} ticker - Symbol ETF (např. "IWDA", "CSPX")
 * @returns {Promise<Array<{ticker, name, weight, sector, country}>>}
 */
export async function fetchETFHoldings(ticker) {
  const upperTicker = ticker.toUpperCase();

  // Kontrola in-memory cache
  const cached = _holdingsCache.get(upperTicker);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    console.log(`[ETF] ${upperTicker}: ✅ cache hit (in-memory), ${cached.holdings.length} položek`);
    return cached.holdings;
  }

  // Zkusíme localStorage (přežije refresh)
  const lsKey = `p212_etf_${upperTicker}`;
  const lsCached = tryLoadFromLocalStorage(lsKey);
  if (lsCached) {
    console.log(`[ETF] ${upperTicker}: ✅ cache hit (localStorage), ${lsCached.holdings.length} položek`);
    _holdingsCache.set(upperTicker, lsCached);
    return lsCached.holdings;
  }

  const csvUrl = ETF_CATALOG[upperTicker];
  if (!csvUrl) {
    console.warn(`[ETF] ${upperTicker}: ❌ ticker není v ETF_CATALOG – přidejte CSV URL`);
    return [];
  }

  if (!PROXY_URL) {
    console.warn(`[ETF] ${upperTicker}: ❌ PROXY_URL není nastavena – bez proxy selže CORS`);
    return [];
  }

  try {
    if (csvUrl.includes('.xlsx')) {
      console.warn(`[ETF] ${upperTicker}: ❌ Vanguard XLSX není podporován (potřebujeme CSV)`);
      return [];
    }

    const proxyUrl = `${PROXY_URL}?url=${encodeURIComponent(csvUrl)}`;
    console.log(`[ETF] ${upperTicker}: 🌐 Stahuji CSV přes proxy…`);
    console.log(`   proxy URL: ${proxyUrl}`);
    console.log(`   zdroj CSV: ${csvUrl}`);

    const response = await fetch(proxyUrl);
    console.log(`[ETF] ${upperTicker}: HTTP ${response.status} ${response.statusText}`);

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const text = await response.text();
    console.log(`[ETF] ${upperTicker}: staženo ${text.length} znaků CSV`);

    const holdings = parseISharesCSV(text);
    console.log(`[ETF] ${upperTicker}: naparsováno ${holdings.length} holdings`);
    if (holdings.length > 0) {
      console.log(`[ETF] ${upperTicker}: top 5 pozic:`, holdings.slice(0, 5).map(
        (h) => `${h.ticker} (${(h.weight * 100).toFixed(2)} %)`
      ).join(', '));
    }

    const entry = { holdings, fetchedAt: Date.now() };
    _holdingsCache.set(upperTicker, entry);
    trySaveToLocalStorage(lsKey, entry);

    return holdings;
  } catch (err) {
    console.error(`[ETF] ${upperTicker}: ❌ Chyba:`, err.message);
    return [];
  }
}

/**
 * Vypočítá skutečnou expozici na každou akcii:
 * přímá pozice + součet vah přes všechna ETF v portfoliu.
 *
 * @param {Array} positions - Pozice z T212 API (každá má .ticker, .currentValue)
 * @param {Map<string, Array>} etfHoldingsMap - Mapa ticker → složení ETF
 * @returns {Array<{ticker, name, directValue, directPct, etfValue, etfPct, totalPct, etfBreakdown}>}
 */
export function calculateOverlap(positions, etfHoldingsMap) {
  const totalPortfolioValue = positions.reduce((s, p) => s + (p.currentValue ?? 0), 0);

  console.group('[ETF] calculateOverlap');
  console.log(`Celková hodnota portfolia (EUR): ${totalPortfolioValue.toFixed(2)}`);
  console.log(`ETF s načtenými daty: ${etfHoldingsMap.size} (${[...etfHoldingsMap.keys()].join(', ') || 'žádné'})`);
  if (etfHoldingsMap.size === 0) {
    console.warn('⚠️  Žádná ETF data – tabulka překryvu bude prázdná nebo jen přímé pozice.');
  }
  console.groupEnd();

  if (totalPortfolioValue === 0) return [];

  // Indexujeme pozice pro rychlé vyhledávání
  const positionMap = new Map(positions.map((p) => [p.ticker?.toUpperCase(), p]));

  // Identifikujeme ETF pozice (ty co mají dostupná data složení)
  const etfPositions = positions.filter((p) => etfHoldingsMap.has(p.ticker?.toUpperCase()));

  // Mapa: ticker_akcie → { directValue, etfContributions: [{etfTicker, value}] }
  const exposureMap = new Map();

  function getOrCreate(ticker, name) {
    if (!exposureMap.has(ticker)) {
      exposureMap.set(ticker, { ticker, name, directValue: 0, etfContributions: [] });
    }
    return exposureMap.get(ticker);
  }

  // Přímé pozice (ne-ETF nebo ETF bez dat)
  for (const pos of positions) {
    const t = pos.ticker?.toUpperCase();
    if (!etfHoldingsMap.has(t)) {
      const entry = getOrCreate(t, pos.fullName ?? t);
      entry.directValue += pos.currentValue ?? 0;
    }
  }

  // ETF expozice
  for (const etfPos of etfPositions) {
    const etfTicker = etfPos.ticker?.toUpperCase();
    const holdings = etfHoldingsMap.get(etfTicker) ?? [];
    const etfValue = etfPos.currentValue ?? 0;

    for (const holding of holdings) {
      const ht = holding.ticker?.toUpperCase() || holding.name?.toUpperCase();
      if (!ht) continue;
      const entry = getOrCreate(ht, holding.name);
      entry.etfContributions.push({
        etfTicker,
        value: etfValue * holding.weight,
        weight: holding.weight,
      });
    }
  }

  // Sestavíme výsledek
  const result = [];
  for (const [ticker, entry] of exposureMap) {
    const etfValue = entry.etfContributions.reduce((s, c) => s + c.value, 0);
    const totalValue = entry.directValue + etfValue;

    if (totalValue < totalPortfolioValue * 0.0001) continue; // Ignorujeme < 0.01 %

    result.push({
      ticker,
      name: entry.name,
      directValue: entry.directValue,
      directPct: (entry.directValue / totalPortfolioValue) * 100,
      etfValue,
      etfPct: (etfValue / totalPortfolioValue) * 100,
      totalValue,
      totalPct: (totalValue / totalPortfolioValue) * 100,
      etfBreakdown: entry.etfContributions,
    });
  }

  return result.sort((a, b) => b.totalPct - a.totalPct);
}

/**
 * Načte složení pro všechna ETF v portfoliu.
 * @param {Array} positions
 * @returns {Promise<Map<string, Array>>}
 */
export async function fetchAllETFHoldings(positions) {
  const etfMap = new Map();
  const knownTickers = new Set(Object.keys(ETF_CATALOG));

  console.group('[ETF] fetchAllETFHoldings – hledám ETF v portfoliu');
  console.log('ETF_CATALOG obsahuje tickery:', [...knownTickers].join(', '));
  console.log('Tickery v portfoliu:', positions.map((p) => p.ticker).join(', '));

  const etfPositions = positions.filter((p) => knownTickers.has(p.ticker?.toUpperCase()));

  if (etfPositions.length === 0) {
    console.warn('⚠️  Žádná pozice neodpovídá tickerům v ETF_CATALOG!');
    console.warn('   Vaše portfolio obsahuje WisdomTree AutoInvest ETF (suffix _EQ), která v katalogu nejsou.');
    console.warn('   Chcete-li ETF překryv, přidejte URL CSV do ETF_CATALOG v src/etf.js.');
  } else {
    console.log('✅ ETF pozice nalezeny:', etfPositions.map((p) => p.ticker).join(', '));
  }
  console.groupEnd();

  await Promise.allSettled(
    etfPositions.map(async (pos) => {
      const ticker = pos.ticker?.toUpperCase();
      const holdings = await fetchETFHoldings(ticker);
      if (holdings.length > 0) etfMap.set(ticker, holdings);
    })
  );

  return etfMap;
}

// ── LocalStorage helpers ──────────────────────────────────────────────────────

function tryLoadFromLocalStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.fetchedAt > CACHE_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function trySaveToLocalStorage(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignorujeme QuotaExceededError
  }
}
