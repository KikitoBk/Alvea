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
  // Penpot can draw in two ways. The new one also exports by itself, the old one
  // asks a server for it; the new one needs WebGL 2.
  const webgl = Boolean(document.createElement('canvas').getContext('webgl2'));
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
    ...(webgl ? ['enable-feature-render-wasm', 'enable-available-viewer-wasm', 'disable-render-switch', 'disable-render-wasm-info'] : []),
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

  /**
   * What Alvéa needs of the drawing (decision 0024): which element is selected,
   * showing one, exporting one. It goes through Penpot's own plugin interface,
   * the one it keeps stable, and runs like a plugin; it adds nothing to the page.
   */
  function bridge() {
    const { penpot, alvea } = globalThis;
    const find = (page, shape) => penpot.currentFile?.pages.find((p) => p.id === page)?.getShapeById(shape) ?? null;
    const about = (s) => ({ shape: s.id, name: s.name, kind: s.type, width: s.width, height: s.height });
    const said = () => {
      const chosen = penpot.selection;
      return { page: penpot.currentPage?.id ?? '', count: chosen.length, ...(chosen.length === 1 ? about(chosen[0]) : {}) };
    };
    penpot.on('selectionchange', () => alvea.selected(said()));
    alvea.ready({
      selection: () => said(),
      find: (page, shape) => {
        const s = find(page, shape);
        return s && about(s);
      },
      // The board that stands for the design: the first one reads, on the first page that has some.
      cover: () => {
        for (const page of penpot.currentFile?.pages ?? []) {
          const boards = (page.root?.children ?? []).filter((s) => s.type === 'board');
          const first = boards.sort((a, b) => a.y - b.y || a.x - b.x)[0];
          if (first) return { page: page.id, ...about(first) };
        }
        return null;
      },
      page: () => penpot.currentPage?.id ?? '',
      openPage: (page) => penpot.currentPage?.id === page || penpot.openPage(page),
      show: (page, shape) => {
        const s = find(page, shape);
        if (!s || penpot.currentPage?.id !== page) return false;
        penpot.selection = [s];
        penpot.viewport.zoomIntoView([s]);
        return true;
      },
      // The bytes go out through `done`: what a plugin returns is frozen first.
      export: (page, shape, type, scale, done, failed) => {
        const s = find(page, shape);
        if (!s) return failed('Cet élément n’est plus dans le design.');
        s.export({ type, scale }).then((bytes) => done(bytes), (e) => failed(String(e?.message ?? e)));
      },
    });
  }
  let asked = null;
  /** Resolves once the drawing can be asked things; never in the viewer, which has no plugins. */
  globalThis.alveaDrawing = () =>
    (asked ??= new Promise((resolve) => {
      const start = async () => {
        const load = globalThis['ɵloadPlugin'];
        if (!load || !document.querySelector('[class*="workspace__workspace-viewport"], [class*="viewport"]')) return setTimeout(start, 300);
        const code = URL.createObjectURL(new Blob([`(${bridge})()`], { type: 'text/javascript' }));
        const manifest = {
          // Penpot's own number for "itself": no permission to grant, not in the list of plugins.
          pluginId: '00000000-0000-0000-0000-000000000000',
          name: 'Alvéa',
          host: base.href,
          code,
          allowBackground: true,
          permissions: ['content:read', 'content:write'],
        };
        await load(manifest, undefined, { alvea: { ready: (api) => resolve(api), selected: (selection) => tell({ type: 'selection', selection: { ...selection } }) } });
        URL.revokeObjectURL(code);
      };
      void start();
    }));

  /** Penpot refuses to be closed while an edit is not saved: that is the sign. */
  globalThis.alveaUnsaved = () => typeof globalThis.onbeforeunload === 'function';
})();
