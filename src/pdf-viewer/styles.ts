export const viewerStyles = `
  :root {
    color-scheme: light dark;
    font-family: var(
      --vscode-font-family,
      -apple-system,
      BlinkMacSystemFont,
      'Segoe UI',
      sans-serif
    );
  }

  .toolbar,
  .toolbar *,
  .outline-sidebar,
  .outline-sidebar *,
  .message-panel,
  .message-panel *,
  .loading-overlay,
  .loading-overlay * {
    box-sizing: border-box;
  }

  [hidden] {
    display: none !important;
  }

  html,
  body {
    width: 100%;
    height: 100%;
  }

  body {
    display: flex;
    flex-direction: column;
    margin: 0;
    overflow: hidden;
    color: var(--vscode-foreground, #cccccc);
    background: var(--vscode-editor-background, #1e1e1e);
    font-size: var(--vscode-font-size, 13px);
  }

  .toolbar button,
  .toolbar input,
  .message-panel button,
  .message-panel input {
    font: inherit;
  }

  .toolbar button,
  .message-panel button {
    min-width: 30px;
    min-height: 30px;
    padding: 4px 9px;
    border: 1px solid transparent;
    border-radius: 3px;
    color: var(--vscode-button-foreground, #ffffff);
    background: var(--vscode-button-background, #0e639c);
    cursor: pointer;
    white-space: nowrap;
  }

  .toolbar button:hover:not(:disabled),
  .message-panel button:hover:not(:disabled) {
    background: var(--vscode-button-hoverBackground, #1177bb);
  }

  .toolbar button:focus-visible,
  .toolbar input:focus-visible,
  .message-panel button:focus-visible,
  .message-panel input:focus-visible,
  .viewer-container:focus-visible {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: 1px;
  }

  .toolbar button[aria-pressed="true"],
  .toolbar button[aria-expanded="true"] {
    border-color: var(--vscode-focusBorder, #007fd4);
    background: var(--vscode-button-hoverBackground, #1177bb);
  }

  .toolbar button:disabled,
  .message-panel button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .toolbar input,
  .message-panel input {
    min-height: 28px;
    padding: 3px 7px;
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: 2px;
    color: var(--vscode-input-foreground, #cccccc);
    background: var(--vscode-input-background, #3c3c3c);
  }

  .toolbar input::placeholder,
  .message-panel input::placeholder {
    color: var(--vscode-input-placeholderForeground, #a6a6a6);
  }

  .toolbar {
    position: relative;
    z-index: 20;
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--vscode-panel-border, #3c3c3c);
    background: var(--vscode-editorGroupHeader-tabsBackground, #252526);
    user-select: none;
  }

  .toolbar-group,
  .search-box,
  .page-info {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .toolbar-group + .toolbar-group {
    padding-left: 8px;
    border-left: 1px solid var(--vscode-panel-border, #3c3c3c);
  }

  .page-info {
    white-space: nowrap;
  }

  #currentPage {
    width: 52px;
    min-height: 30px;
    padding: 3px 4px;
    text-align: center;
    appearance: textfield;
  }

  #currentPage::-webkit-inner-spin-button,
  #currentPage::-webkit-outer-spin-button {
    margin: 0;
    appearance: none;
  }

  .zoom-info {
    min-width: 48px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .search-box {
    flex: 1 1 260px;
    min-width: 180px;
    max-width: 460px;
  }

  .search-box input {
    width: min(240px, 100%);
  }

  .search-info {
    min-width: 68px;
    color: var(--vscode-descriptionForeground, #cccccc);
    font-size: 12px;
    white-space: nowrap;
  }

  .toolbar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
  }

  .viewer-shell {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
  }

  .outline-sidebar {
    display: flex;
    flex-direction: column;
    flex: 0 0 240px;
    max-width: 45%;
    min-width: 180px;
    border-right: 1px solid var(--vscode-panel-border, #3c3c3c);
    background: var(--vscode-sideBar-background, #252526);
    color: var(--vscode-sideBar-foreground, var(--vscode-foreground, #cccccc));
    overflow: hidden;
  }

  .outline-header {
    padding: 8px 12px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    border-bottom: 1px solid var(--vscode-panel-border, #3c3c3c);
    color: var(--vscode-descriptionForeground, #cccccc);
  }

  .outline-tree {
    flex: 1 1 auto;
    overflow: auto;
    padding: 6px 4px;
  }

  .outline-list {
    list-style: none;
    margin: 0;
    padding-left: 12px;
  }

  .outline-tree > .outline-list {
    padding-left: 0;
  }

  .outline-link {
    display: block;
    width: 100%;
    padding: 4px 8px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .outline-link:hover {
    background: var(--vscode-list-hoverBackground, rgba(127, 127, 127, 0.2));
  }

  .outline-empty {
    padding: 12px;
    font-size: 12px;
    color: var(--vscode-descriptionForeground, #999999);
  }

  .viewer-stage {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
  }

  .viewer-container {
    position: absolute;
    inset: 0;
    overflow: auto;
    background: var(--vscode-editor-background, #1e1e1e);
    scrollbar-color: var(--vscode-scrollbarSlider-background, #79797966) transparent;
  }

  .viewer-container.dark-reading .pdfViewer .page canvas {
    filter: invert(0.88) hue-rotate(180deg);
  }

  .pdfViewer {
    padding: 12px 0 20px;
  }

  .pdfViewer .page {
    margin: 0 auto 16px;
    border: 0;
    background-color: #ffffff;
    box-shadow: 0 3px 14px rgba(0, 0, 0, 0.45);
  }

  .pdfViewer .textLayer {
    user-select: text;
  }

  .loading-overlay,
  .message-panel {
    position: absolute;
    top: 50%;
    left: 50%;
    z-index: 30;
    transform: translate(-50%, -50%);
  }

  .loading-overlay {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border: 1px solid var(--vscode-widget-border, #454545);
    border-radius: 5px;
    background: var(--vscode-editorWidget-background, #252526);
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.3);
  }

  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid var(--vscode-progressBar-background, #0e70c0);
    border-right-color: transparent;
    border-radius: 50%;
    animation: mdx-pdf-spin 0.8s linear infinite;
  }

  .message-panel {
    width: min(420px, calc(100% - 32px));
    padding: 20px;
    border: 1px solid var(--vscode-widget-border, #454545);
    border-radius: 6px;
    background: var(--vscode-editorWidget-background, #252526);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  }

  .message-panel h1 {
    margin: 0 0 10px;
    font-size: 16px;
  }

  .message-panel p {
    margin: 0 0 16px;
    color: var(--vscode-descriptionForeground, #cccccc);
    line-height: 1.45;
  }

  .error-panel h1,
  .error-panel p {
    color: var(--vscode-errorForeground, #f48771);
  }

  .password-panel label {
    display: block;
    margin-bottom: 5px;
  }

  .password-panel input {
    width: 100%;
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  @keyframes mdx-pdf-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 760px) {
    .toolbar {
      flex-wrap: wrap;
    }

    .search-box {
      order: 3;
      flex-basis: calc(100% - 42px);
      max-width: none;
    }

    .search-box input {
      flex: 1 1 auto;
      width: auto;
    }

    .toolbar-actions {
      order: 4;
    }

    .outline-sidebar {
      flex-basis: 190px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
      border-right-color: var(--vscode-progressBar-background, #0e70c0);
    }
  }
`;
