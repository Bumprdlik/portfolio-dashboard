<script>
  import { setCredentials, setProxyUrl } from '../lib/api.js';
  import { showToast } from '../stores/toasts.js';

  export let onSuccess;

  let apiKey    = '';
  let apiSecret = '';
  let proxyUrl  = '';

  function submit() {
    if (!apiKey.trim()) { showToast('API klíč je povinný.', 'error'); return; }
    localStorage.setItem('p212_credentials', JSON.stringify({ apiKey: apiKey.trim(), apiSecret: apiSecret.trim() }));
    if (proxyUrl.trim()) localStorage.setItem('p212_proxy_url', proxyUrl.trim());
    else localStorage.removeItem('p212_proxy_url');
    setCredentials(apiKey.trim(), apiSecret.trim());
    setProxyUrl(proxyUrl.trim());
    onSuccess?.();
  }
</script>

<div class="modal-overlay">
  <div class="modal">
    <h2>Vítejte v Portfolio 212</h2>
    <p>Zadejte Trading 212 API klíč pro přístup k datům portfolia.</p>
    <form on:submit|preventDefault={submit}>
      <label>
        API klíč <span class="required">*</span>
        <input type="text" bind:value={apiKey} placeholder="Vložte API klíč…" required />
      </label>
      <label>
        API secret
        <input type="text" bind:value={apiSecret} placeholder="Vložte API secret…" />
      </label>
      <label>
        CORS Proxy URL
        <input type="url" bind:value={proxyUrl} placeholder="https://portfolio212-proxy.workers.dev" />
        <span class="hint">Cloudflare Worker proxy pro přístup k T212 API z prohlížeče.</span>
      </label>
      <button type="submit" class="btn-primary">Připojit portfolio</button>
    </form>
  </div>
</div>
