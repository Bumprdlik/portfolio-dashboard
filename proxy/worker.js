/**
 * Cloudflare Worker – CORS proxy pro Trading 212 API a ETF CSV data.
 *
 * Nasazení:
 *   1. Zkopírujte tento soubor do Cloudflare Workers (dash.cloudflare.com)
 *   2. Nebo použijte wrangler: wrangler deploy proxy/worker.js
 *
 * Podporované módy:
 *   - /api/v0/*   → přeposílá na https://live.trading212.com/api/v0/*
 *   - /?url=...   → obecný proxy pro ETF CSV (jen povolené domény)
 */

const T212_BASE = 'https://live.trading212.com/api/v0';

// Povolené domény pro obecný proxy (ETF data)
const ALLOWED_PROXY_DOMAINS = [
  'www.ishares.com',
  'ishares.com',
  'www.vanguard.co.uk',
  'vanguard.co.uk',
  'www.vanguard.com',
  'vanguard.com',
  'etf.invesco.com',
  'www.ssga.com',
  'www.amundietf.com',
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Requested-With',
  'Access-Control-Expose-Headers': 'x-ratelimit-remaining, x-ratelimit-reset, x-ratelimit-limit',
};

export default {
  async fetch(request, env, ctx) {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    // Mode 1: T212 API proxy (/api/v0/...)
    if (url.pathname.startsWith('/api/v0/')) {
      return handleT212Request(request, url);
    }

    // Mode 2: Generic proxy (?url=https://...)
    const targetUrl = url.searchParams.get('url');
    if (targetUrl) {
      return handleGenericProxy(request, targetUrl);
    }

    return new Response(
      JSON.stringify({ error: 'Neplatná cesta. Použijte /api/v0/* nebo ?url=...' }),
      { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  },
};

async function handleT212Request(request, url) {
  const path = url.pathname.replace('/api/v0', '') + url.search;
  const targetUrl = `${T212_BASE}${path}`;

  const authHeader = request.headers.get('Authorization');
  if (!authHeader) {
    return new Response(
      JSON.stringify({ error: 'Chybí Authorization hlavička' }),
      { status: 401, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }

  try {
    const t212Response = await fetch(targetUrl, {
      method: request.method,
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    });

    // Předáme důležité hlavičky včetně rate limit
    const responseHeaders = {
      ...CORS_HEADERS,
      'Content-Type': t212Response.headers.get('Content-Type') || 'application/json',
    };

    for (const h of ['x-ratelimit-remaining', 'x-ratelimit-reset', 'x-ratelimit-limit', 'retry-after']) {
      const val = t212Response.headers.get(h);
      if (val !== null) responseHeaders[h] = val;
    }

    const body = await t212Response.text();
    return new Response(body, { status: t212Response.status, headers: responseHeaders });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Chyba proxování: ${err.message}` }),
      { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }
}

async function handleGenericProxy(request, targetUrl) {
  let parsedUrl;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    return new Response(
      JSON.stringify({ error: 'Neplatné URL' }),
      { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }

  // Bezpečnostní kontrola – povolujeme jen vybrané domény
  if (!ALLOWED_PROXY_DOMAINS.includes(parsedUrl.hostname)) {
    return new Response(
      JSON.stringify({ error: `Doména ${parsedUrl.hostname} není povolena` }),
      { status: 403, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }

  try {
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Portfolio212/1.0)',
        Accept: 'text/csv, application/csv, text/plain, */*',
      },
    });

    const contentType = response.headers.get('Content-Type') || 'text/csv';
    const body = await response.arrayBuffer();

    return new Response(body, {
      status: response.status,
      headers: { ...CORS_HEADERS, 'Content-Type': contentType },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Chyba načítání ETF dat: ${err.message}` }),
      { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }
}
