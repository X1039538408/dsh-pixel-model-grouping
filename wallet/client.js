window.__ModuleLoader__.load({
  id: 'dsh-pixel-wallet-badge',
  factory(require) {
    const { createElement: h, useEffect, useSyncExternalStore } = require('react');
    const groups = new Map([['pixel-codex-subscription', 'codex'], ['pixel-api', 'api']]);
    const format = new Map(['CNY', 'USD'].map(currency => [currency, new Intl.NumberFormat('zh-CN', {
      style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 4,
    })]));

    function walletStore(rpc, now = Date.now) {
      let generation = 0;
      let snapshot = {};
      let pending;
      const listeners = new Set();
      const publish = value => { snapshot = value; for (const fn of listeners) fn(); };
      const call = async (action, signal) => {
        const r = await rpc.call('/pixel-codex-subscription', 'settings', { action }, signal);
        return r?.ok === true ? r.value : null;
      };
      async function read(signal) {
        // Fail closed if this adapter does not own the route or the peer cannot read status.
        const status = await call('status', signal);
        if (status?.ok !== true || !status.status?.configured) return {};
        const routes = [...groups].filter(([id, group]) => {
          const entry = status.status.groups?.[group];
          return entry?.registered === true && entry.canConfigure === true && entry.provider === id;
        }).map(([id]) => id);
        if (!routes.length || signal.aborted) return {};
        try {
          const r = await call('balance', signal);
          if (r?.code === 'ACCESS_DENIED' || r?.code === 'MISSING_CREDENTIAL' || r == null) return {};
          const b = r?.balance;
          if (r.ok !== true || b?.scope !== 'wallet' || !Number.isFinite(b.amount) || !format.has(b.currency)) {
            return { routes, text: '余额不可用' };
          }
          return { routes, text: `余额 ${format.get(b.currency).format(b.amount)}` };
        } catch { return { routes, text: '余额不可用' }; }
      }
      return {
        getSnapshot: () => snapshot,
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        reset() {
          generation++;
          pending?.controller.abort();
          pending = undefined;
          publish({});
        },
        load() {
          if (pending) return pending.promise;
          if (snapshot.expires > now()) return Promise.resolve();
          const epoch = generation;
          const controller = new AbortController();
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
          const promise = read(signal).catch(() => ({})).then(value => {
            if (epoch !== generation) return;
            pending = undefined;
            publish({ ...value, epoch, expires: now() + 60_000 });
          });
          pending = { promise, controller };
          return promise;
        },
      };
    }

    function WalletBadge({ directory, store, connection }) {
      const route = useSyncExternalStore(fn => directory.subscribe(fn), () => {
        const selection = directory.getSnapshot();
        return selection.routable === true ? selection.current?.provider : undefined;
      });
      const generation = useSyncExternalStore(fn => connection.generation.subscribe(fn), () => connection.generation.getSnapshot());
      const data = useSyncExternalStore(store.subscribe, store.getSnapshot);
      useEffect(() => {
        if (!groups.has(route) || !generation) return;
        const refresh = () => { if (document.visibilityState === 'visible') void store.load(); };
        refresh();
        document.addEventListener('visibilitychange', refresh);
        return () => document.removeEventListener('visibilitychange', refresh);
      }, [route, generation, data.epoch === undefined, store]);
      if (!generation || !data.routes?.includes(route) || !data.text) return null;
      return h('span', {
        role: 'status', title: `Pixel 钱包 · ${data.text}`,
        style: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', fontWeight: 500,
          fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          minWidth: 0, maxWidth: 'min(28vw, 140px)' },
      }, data.text);
    }

    return {
      inject: ['slots', 'connection', 'modelDirectories', 'remote'],
      apply(ctx) {
        const connection = ctx.get('connection');
        const directories = ctx.get('modelDirectories');
        const store = walletStore(connection.rpc);
        ctx.effect(() => {
          const cleanups = [connection.generation.subscribe(store.reset), ...[
            'credentials/record-updated', 'credentials/reference-updated', 'llm/adapters-updated',
          ].map(event => ctx.remote.$on(event, store.reset))];
          return () => { for (const dispose of cleanups) dispose(); store.reset(); };
        }, 'pixel-wallet: cache lifetime');
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right', id: 'pixel-wallet-badge', order: 16,
          inject: sessionId => ({ directory: directories.directoryFor(sessionId).store, store, connection }),
        }, WalletBadge));
      },
    };
  },
});
