// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Loaded before Penpot, in its page (decision 0022): settings, and the few
 * things that differ when there is no server behind it.
 */
(() => {
  const base = new URL('./', location.href);
  base.search = '';
  globalThis.penpotPublicURI = base.href;
  globalThis.penpotFlags = [
    'disable-registration',
    'disable-login-with-password',
    'disable-onboarding',
    'disable-dashboard-templates-section',
    'disable-admin-console',
    'disable-telemetry',
    'disable-user-feedback',
    'disable-access-tokens',
    'disable-webhooks',
    'disable-subscriptions',
    'disable-mcp',
    'disable-error-reporting',
    'enable-hide-release-modal',
    // One shape map, whole: the copy kept on the device is read by the server module.
    'disable-feature-fdata-objects-map',
    'enable-feature-render-wasm',
    'enable-available-viewer-wasm',
  ].join(' ');

  // Live messages between people come from a server: here, silence.
  const Native = globalThis.WebSocket;
  class Quiet extends EventTarget {
    readyState = 0;
    bufferedAmount = 0;
    protocol = '';
    extensions = '';
    binaryType = 'blob';
    constructor(url) {
      super();
      this.url = String(url);
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.(new Event('open'));
      });
    }
    send() {}
    close() {
      this.readyState = 3;
      this.onclose?.(new CloseEvent('close', { wasClean: true, code: 1000 }));
    }
  }
  globalThis.WebSocket = new Proxy(Native, {
    construct: (target, args) => (/\/ws\//.test(String(args[0])) ? new Quiet(args[0]) : new target(...args)),
  });

  // "Back to the dashboard" is back to Alvéa.
  const tell = (message) => parent !== window && parent.postMessage({ from: 'penpot', ...message }, location.origin);
  const leaves = (url) => /[?&]screen=(?:dashboard|settings|auth)/.test(String(url ?? ''));
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name].bind(history);
    history[name] = (state, title, url) => {
      if (leaves(url)) return tell({ type: 'back' });
      return original(state, title, url);
    };
  }
  // Presenting opens a tab of its own: here it takes the editor's place, once all is saved.
  const open = globalThis.open.bind(globalThis);
  const go = (href) => (globalThis.alveaUnsaved() ? setTimeout(() => go(href), 150) : location.assign(href));
  globalThis.open = (url, ...rest) => {
    if (leaves(url)) return tell({ type: 'back' }), null;
    const href = new URL(String(url ?? ''), location.href).href;
    if (parent === window || !href.startsWith(base.href)) return open(url, ...rest);
    go(href);
    return window;
  };
  document.addEventListener(
    'click',
    (e) => {
      const link = e.target instanceof Element && e.target.closest('a[href]');
      if (!link || !leaves(link.href)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      tell({ type: 'back' });
    },
    true,
  );

  // Links to share need a server to answer them.
  const style = document.createElement('style');
  style.textContent = '[class*="viewer_header__share-btn"] { display: none !important; }';
  document.head.append(style);

  /** Penpot refuses to be closed while an edit is not saved: that is the sign. */
  globalThis.alveaUnsaved = () => typeof globalThis.onbeforeunload === 'function';
})();
