# Portfolio 212

PWA dashboard pro sledování Trading 212 portfolia. Čistě statická aplikace – žádný backend, vše běží v prohlížeči.

## Funkce

- **Realtime přehled** – hodnota portfolia, celkový výnos, dividendy YTD, počet pozic
- **Výkonnostní graf** – vývoj portfolia vs. S&P 500 benchmark (1M / 3M / 6M / 1R / Vše)
- **Tabulka pozic** – seřaditelná, prohledávatelná, s P/L a váhovými progress bary
- **ETF překryv** – skutečná expozice = přímá pozice + expozice přes ETF (pouze ETF s veřejným CSV, např. iShares)
- **Dividendy** – sloupcový graf po měsících s rozpadem na tickery
- **PWA** – instalovatelné, offline podpora s cached daty
- **Dark / Light mode** – automaticky dle systému, přepínatelné ručně

---

## Rychlý start

### 1. Vygenerování Trading 212 API klíče

1. Přihlaste se do [Trading 212](https://www.trading212.com/)
2. Přejděte do **Nastavení → API (Beta)**
3. Klikněte na **Create key** – pojmenujte ho (např. „Portfolio Dashboard")
4. Zaškrtněte tato oprávnění (ostatní nechte vypnutá):

   | Oprávnění | Potřeba pro |
   |-----------|-------------|
   | ✅ Account data | Přehled účtu, měna |
   | ✅ History | Základ pro historii |
   | ✅ History - Dividends | Dividendy YTD |
   | ✅ History - Orders | Výkonnostní graf |
   | ✅ History - Transactions | Historie transakcí |
   | ✅ Metadata | Názvy instrumentů |
   | ✅ Portfolio | Pozice a P/L |
   | ❌ Orders - Execute | **Nezaškrtávat** – zbytečné riziko |
   | ❌ Orders - Read | Není potřeba |
   | ❌ Pies - Read | Není potřeba |
   | ❌ Pies - Write | **Nezaškrtávat** |

5. Zkopírujte **API Key i Secret** – oba se zobrazí jen jednou při vytvoření, poté je nelze znovu zobrazit!

> **Bezpečnost:** API klíč je uložen pouze v `localStorage` vašeho prohlížeče.
> Nikam se neodesílá kromě Trading 212 API (přes váš Cloudflare Worker).

---

### 2. Nasazení Cloudflare Worker (CORS proxy)

Trading 212 API nepodporuje CORS, proto je nutný proxy server.
Cloudflare Workers má velkorysý free tier (100 000 req/den).

#### Možnost A – Wrangler CLI

```bash
# Nainstalujte Wrangler
npm install -g wrangler

# Přihlaste se do Cloudflare
wrangler login

# Nasaďte Worker
wrangler deploy proxy/worker.js --name portfolio212-proxy
```

Po nasazení dostanete URL ve tvaru `https://portfolio212-proxy.<váš-subdomain>.workers.dev`.

#### Možnost B – Cloudflare Dashboard

1. Jděte na [dash.cloudflare.com](https://dash.cloudflare.com/) → **Workers & Pages**
2. Klikněte **Create Application → Create Worker**
3. Pojmenujte Worker (např. `portfolio212-proxy`)
4. Klikněte **Edit code** a vložte obsah souboru `proxy/worker.js`
5. Klikněte **Deploy**

#### Konfigurace Worker URL v aplikaci

V onboarding formuláři nebo v Nastavení zadejte Worker URL do pole **CORS Proxy URL**.

---

### 3. Spuštění lokálně

```bash
# Klonujte repozitář
git clone https://github.com/<váš-username>/portfolio-dashboard.git
cd portfolio-dashboard

# Spusťte lokální server (nutné pro ES modules a Service Worker)
npx serve .
# nebo
python3 -m http.server 8080
# nebo
npx http-server . -p 8080
```

Otevřete `http://localhost:8080` v prohlížeči.

> **Pozor:** `file://` protokol nefunguje pro ES modules a Service Worker.
> Vždy používejte lokální HTTP server.

---

### 4. GitHub Pages

1. Pushněte repozitář na GitHub
2. Jděte do **Settings → Pages**
3. Zvolte **Source: Deploy from a branch → main → / (root)**
4. Počkejte ~1 minutu, pak přejděte na `https://<username>.github.io/<repo-name>/`

> **Tip:** Pokud je aplikace v podadresáři, upravte `start_url` v `manifest.json`
> a přidejte `<base href="/repo-name/">` do `index.html`.

---

## Konfigurace

### API autentizace

Aplikace podporuje dva módy:

| Mód | Popis |
|-----|-------|
| **API Key + Secret** | Vyplňte obě pole – použije `Authorization: Basic base64(key:secret)` |
| **API Key only** | Nechte Secret prázdný – použije `Authorization: Bearer <api_key>` (jen pokud T212 Secret nevygenerovalo) |

### ETF overlap

Funkce ETF překryvu automaticky detekuje ETF v portfoliu a stáhne jejich složení z iShares.
Podporované ETF: `IWDA`, `CSPX`, `SWDA`, `IUSA`, `EQQQ`, `IUSQ` a další.

> **Poznámka:** WisdomTree AutoInvest ETF (suffix `_EQ`, např. `QGRWd_EQ`) nemají veřejné CSV –
> sekce ETF překryvu zobrazuje pouze přímé pozice v ETF z katalogu.

Pro přidání vlastního ETF editujte `ETF_CATALOG` v `src/etf.js`:

```js
const ETF_CATALOG = {
  // ...
  'VÁŠE_ETF': 'https://www.ishares.com/...holdings.csv',
};
```

---

## Struktura projektu

```
portfolio-dashboard/
├── index.html          # Hlavní HTML (onboarding modal, layout, grafy)
├── manifest.json       # PWA manifest
├── sw.js               # Service Worker (cache-first + network-first)
├── src/
│   ├── api.js          # Trading 212 REST API wrapper + rate limit handling
│   ├── etf.js          # ETF složení + výpočet překryvů
│   ├── charts.js       # Chart.js inicializace a update funkce
│   └── app.js          # Hlavní logika, state management, event handlers
├── styles/
│   └── main.css        # CSS custom properties, dark/light mode, responsive
├── proxy/
│   └── worker.js       # Cloudflare Worker (CORS proxy pro T212 API + ETF CSV)
└── icons/
    ├── icon-192.svg    # PWA ikona 192×192
    ├── icon-512.svg    # PWA ikona 512×512
    └── icon-maskable.svg # Maskable ikona pro Android
```

---

## Technologie

- **Vanilla JS** (ES modules, žádný framework, žádný bundler)
- **[Chart.js 4](https://www.chartjs.org/)** – grafy (načteno přes CDN)
- **CSS Custom Properties** – theming, dark/light mode
- **Service Worker** – offline podpora
- **Cloudflare Workers** – CORS proxy (free tier)

---

## Bezpečnost & soukromí

- API klíč je uložen pouze v `localStorage` vašeho prohlížeče
- Cloudflare Worker nevytváří žádné logy (výchozí chování na free plánu)
- Aplikace neobsahuje žádné trackery ani analytiku
- Chart.js je načten z CDN (jsdelivr.net) – bez externích trackerů

---

## Řešení problémů

| Problém | Řešení |
|---------|--------|
| „CORS chyba" | Nastavte Cloudflare Worker proxy URL v nastavení |
| „Neplatný API klíč" | Ověřte klíč v T212 nastavení, zkontrolujte oprávnění |
| „Rate limit" | Aplikace automaticky zpomalí; T212 limit je ~1 req/s |
| Grafy se nezobrazují | Zkontrolujte, že Chart.js je dostupné (internet připojení) |
| ETF data nejsou | Nastavte proxy, podporované ETF viz `ETF_CATALOG` v `src/etf.js` |
| Offline data jsou stará | Klikněte Refresh nebo vymažte cache v DevTools |

---

## Licence

MIT – Použijte jak chcete, na vlastní riziko.
