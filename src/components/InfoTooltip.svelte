<script>
  export let text = '';
</script>

<span class="info-tooltip" data-tooltip={text} aria-label={text}>ⓘ</span>

<style>
  .info-tooltip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 0.72rem;
    color: var(--text-muted);
    cursor: help;
    margin-left: 5px;
    position: relative;
    vertical-align: middle;
  }

  .info-tooltip::after {
    content: attr(data-tooltip);
    position: absolute;
    bottom: calc(100% + 8px);
    left: 50%;
    transform: translateX(-50%);
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    color: var(--text-primary);
    font-size: 0.78rem;
    font-weight: 400;
    line-height: 1.5;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    width: 220px;
    white-space: normal;
    text-align: left;
    box-shadow: var(--shadow-md);
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.15s ease;
    z-index: 200;
  }

  .info-tooltip::before {
    content: '';
    position: absolute;
    bottom: calc(100% + 2px);
    left: 50%;
    transform: translateX(-50%);
    border: 5px solid transparent;
    border-top-color: var(--border);
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.15s ease;
    z-index: 201;
  }

  .info-tooltip:hover::after,
  .info-tooltip:hover::before {
    opacity: 1;
  }
</style>
