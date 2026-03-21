<script>
  import { setCredentials, setProxyUrl } from '../lib/api.js';
  import { showToast } from '../stores/toasts.js';

  export let open = false;
  export let onSave;

  let apiKey    = '';
  let apiSecret = '';
  let proxyUrl  = '';

  $: if (open) {
    const creds = JSON.parse(localStorage.getItem('p212_credentials') ?? '{}');
    apiKey    = creds.apiKey    ?? '';
    apiSecret = creds.apiSecret ?? '';
    proxyUrl  = localStorage.getItem('p212_proxy_url') ?? '';
  }

  function save() {
    localStorage.setItem('p212_credentials', JSON.stringify({ apiKey: apiKey.trim(), apiSecret: apiSecret.trim() }));
    if (proxyUrl.trim()) localStorage.setItem('p212_proxy_url', proxyUrl.trim());
    else localStorage.removeItem('p212_proxy_url');
    setCredentials(apiKey.trim(), apiSecret.trim());
    setProxyUrl(proxyUrl.trim());
    open = false;
    showToast('Nastavení uloženo. Obnovuji data…', 'success', 3000);
    onSave?.();
  }

  function clearData() {
    if (!confirm('Opravdu smazat všechna uložená data a přihlašovací údaje?')) return;
    localStorage.clear();
    location.reload();
  }
</script>

{#if open}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div class="modal-overlay" on:click|self={() => open = false}>
    <div class="modal" role="dialog" aria-modal="true" aria-label="Nastavení">
      <div class="modal-header">
        <h2>Nastavení</h2>
        <button class="modal-close" on:click={() => open = false} aria-label="Zavřít">×</button>
      </div>
      <form on:submit|preventDefault={save}>
        <label>
          API klíč
          <input type="text" bind:value={apiKey} placeholder="Vložte API klíč…" />
        </label>
        <label>
          API secret
          <input type="text" bind:value={apiSecret} placeholder="Vložte API secret…" />
        </label>
        <label>
          CORS Proxy URL
          <input type="url" bind:value={proxyUrl} placeholder="https://portfolio212-proxy.workers.dev" />
        </label>
        <div class="modal-actions">
          <button type="submit" class="btn-primary">Uložit</button>
          <button type="button" class="btn-danger" on:click={clearData}>Smazat data</button>
        </div>
      </form>
    </div>
  </div>
{/if}
