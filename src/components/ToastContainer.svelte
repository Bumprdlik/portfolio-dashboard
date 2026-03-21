<script>
  import { toasts, removeToast } from '../stores/toasts.js';

  const icons = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' };
</script>

<div class="toast-container" id="toast-container">
  {#each $toasts as toast (toast.id)}
    <div class="toast toast-{toast.type} toast-visible" role="alert">
      <span class="toast-icon">{icons[toast.type] ?? 'ℹ'}</span>
      <span class="toast-msg">{toast.message}</span>
      <button class="toast-close" aria-label="Zavřít" on:click={() => removeToast(toast.id)}>×</button>
    </div>
  {/each}
</div>
