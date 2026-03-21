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

<div class="modal">
  <div class="modal-content">
    <h2>Vítejte v Portfolio 212</h2>
    <p>Zadejte Trading 212 API klíč pro přístup k datům portfolia.</p>
    <form on:submit|preventDefault={submit}>
      <div class="form-group">
        <label for="ob-api-key">API klíč *</label>
        <input id="ob-api-key" type="text" bind:value={apiKey} placeholder="Vložte API klíč…" required />
      </div>
      <div class="form-group">
        <label for="ob-api-secret">API secret</label>
        <input id="ob-api-secret" type="text" bind:value={apiSecret} placeholder="Vložte API secret…" />
      </div>
      <div class="form-group">
        <label for="ob-proxy">CORS Proxy URL</label>
        <input id="ob-proxy" type="url" bind:value={proxyUrl} placeholder="https://portfolio212-proxy.workers.dev" />
        <span class="form-hint">Cloudflare Worker proxy pro přístup k T212 API z prohlížeče.</span>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn-primary">Připojit portfolio</button>
      </div>
    </form>
  </div>
</div>
