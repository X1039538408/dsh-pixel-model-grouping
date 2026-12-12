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
        load(force = false) {
          if (pending) return pending.promise;
          if (!force && snapshot.expires > now()) return Promise.resolve();
          const epoch = generation;
          const controller = new AbortController();
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
          const promise = read(signal).catch(() => snapshot.routes ? { routes: snapshot.routes, text: '余额不可用' } : {}).then(value => {
            if (epoch !== generation) return;
            pending = undefined;
            if (value.text === '余额不可用' && snapshot.text?.startsWith('余额 ')) {
              value.text = snapshot.text;
              value.stale = true;
            }
            publish({ ...value, epoch, expires: now() + 60_000 });
          });
          pending = { promise, controller };
          return promise;
        },
      };
    }

    const { useState, useRef } = require('react');
    const line = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 };
    const quiet = { color: 'var(--dsw-alias-label-secondary, inherit)' };
    const button = { background: 'transparent', border: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', padding: '4px 6px' };
    const link = (path, text, style) => h('a', { href: `https://api.ai-pixel.online/${path}`, target: '_blank', rel: 'noopener noreferrer', style }, text);
    const count = n => Number.isSafeInteger(n) && n >= 0;
    const tokens = n => count(n) ? n.toLocaleString('zh-CN') : '—';
    const yuan = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 6 });
    const money = n => Number.isFinite(n) && n >= 0 ? yuan.format(n) : '—';
    const row = (label, value) => h('div', { style: line }, h('span', { style: quiet }, label), h('span', { style: { overflowWrap: 'anywhere', textAlign: 'right' } }, value));
    const notices = new Map([
      ['needs_token', '请在 Pixel 插件设置中配置有 usage:read 权限的日志令牌。'],
      ['denied', '日志访问被拒绝，请在 Pixel 插件设置中检查令牌及 usage:read 权限。'],
      ['unavailable', '账单暂不可用，请稍后刷新。'],
    ]);
    function details(wallet) {
      const latest = wallet.latest;
      const ratio = count(latest?.input) && latest.input > 0 && count(latest.cached) && latest.cached <= latest.input
        ? latest.cached / latest.input : undefined;
      const coverage = count(wallet.total) && count(wallet.matched) && wallet.matched <= wallet.total;
      const available = wallet.state === 'ok';
      const notice = wallet.state === 'local' ? null : notices.get(wallet.state) || (!latest ? '本会话暂无请求。' : !latest.room || latest.fee == null ? '部分请求信息待同步。' : null);
      return h('div', { style: { display: 'grid', gap: 6 } },
        notice && h('div', { role: 'status', style: quiet }, notice),
        latest && h('strong', null, '最近一次请求'),
        latest && row('模型', [latest.model, latest.effort].filter(s => typeof s === 'string').join(' · ') || '—'),
        latest && row('房间', /^room-\d{1,20}$/.test(latest.room) ? latest.room : '—'),
        latest && row('缓存命中率', ratio === undefined ? '—' : `${(ratio * 100).toFixed(1)}%`),
        ratio !== undefined && h('progress', { 'aria-label': '缓存命中率', value: ratio, max: 1, style: { width: '100%', height: 6 } }),
        latest && row('输入 / 缓存 / 输出', [latest.input, latest.cached, latest.output].map(tokens).join(' / ')),
        row('本次费用', money(latest?.fee)),
        row(`本会话 · 已记录部分${coverage ? ` (${wallet.matched}/${wallet.total} 笔)` : ''}`, money(coverage && wallet.matched ? wallet.session : undefined)),
        h('strong', { style: { marginTop: 6 } }, '日志令牌账户 · 北京时间'),
        row('今日消费', money(available ? wallet.today : undefined)),
        row('本月消费', money(available ? wallet.month : undefined)));
    }

    // A keyed instance owns exactly one session, route, connection and credential epoch.
    const clock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    function WalletButton({ sessionId, store, connection, text, stale }) {
      const popup = useRef(null);
      const trigger = useRef(null);
      const cache = useRef({}).current;
      const [view, setView] = useState(null);
      const publish = () => {
        if (cache.open) setView({ ...cache.data, loading: !!cache.pending, at: cache.at, failed: cache.failed, previous: cache.previous });
      };
      function stop() {
        cache.pending?.abort();
        cache.pending = null;
      }
      function dismissPanel() {
        cache.open = false;
        setView(null);
      }
      function close() {
        dismissPanel();
        popup.current?.hidePopover();
      }
      function discard() {
        cache.data = cache.at = cache.expires = undefined;
        cache.failed = false;
      }
      async function refresh(force = false) {
        clearTimeout(cache.timer);
        if (cache.pending) return publish();
        void store.load(force || !!cache.changed);
        if (!force && cache.expires > Date.now()) return publish();
        const controller = new AbortController();
        cache.pending = controller;
        cache.changed = false;
        cache.failed = false;
        publish();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
        const call = async action => {
          const r = await connection.rpc.call('/pixel-codex-subscription', 'settings', { action, sessionId }, signal);
          return r?.ok === true ? r.value : null;
        };
        if (!cache.at) void call('walletLocal').then(r => {
          if (cache.pending !== controller || signal.aborted || !r?.ok || r.wallet?.state !== 'local') return;
          cache.data = r.wallet;
          publish();
        }).catch(() => {});
        try {
          const r = await call('wallet');
          if (cache.pending !== controller) return;
          const data = r?.ok && r.wallet;
          if (signal.aborted) throw Error();
          if (data?.state === 'ok') {
            cache.previous = undefined;
            cache.data = data;
            cache.at = Date.now();
            cache.expires = cache.at + 60_000;
          } else if (data?.state === 'unavailable' || !r) {
            if (!cache.at && data) cache.data = data;
            throw Error();
          } else {
            discard();
            cache.previous = undefined;
            cache.data = notices.has(data?.state) ? data : { state: 'unavailable' };
            if (data?.state === 'needs_token') cache.expires = Date.now() + 60_000;
          }
        } catch {
          if (cache.pending !== controller) return;
          cache.failed = !!cache.at;
          cache.expires = 0;
          if (!cache.at) cache.data = { ...cache.data, state: 'unavailable' };
        } finally {
          if (cache.pending === controller) {
            stop();
            publish();
          }
        }
      }
      useEffect(() => {
        const off = store.onStatus((id, running) => {
          if (id !== sessionId || typeof running !== 'boolean') return;
          if (cache.running === running) return;
          cache.running = running;
          clearTimeout(cache.timer);
          if (running) return;
          if (cache.at) cache.previous = { data: cache.data, at: cache.at };
          stop();
          discard(); // Never attach an earlier room or fee to the new request.
          cache.changed = true;
          if (cache.open) void refresh();
          else cache.timer = setTimeout(() => void refresh(), 800);
        });
        return () => { off(); clearTimeout(cache.timer); stop(); };
      }, []);
      function place() {
        const rect = trigger.current.getBoundingClientRect();
        const node = popup.current;
        node.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - node.offsetWidth - 8))}px`;
        node.style.top = `${Math.max(8, rect.top - node.offsetHeight - 6)}px`;
      }
      useEffect(() => {
        const node = popup.current;
        const dismiss = e => { if (e.newState === 'closed') dismissPanel(); };
        node.addEventListener('beforetoggle', dismiss);
        const reposition = () => { if (node.matches(':popover-open')) place(); };
        const observer = new ResizeObserver(reposition);
        observer.observe(node);
        window.addEventListener('resize', reposition);
        return () => {
          node.removeEventListener('beforetoggle', dismiss);
          observer.disconnect();
          window.removeEventListener('resize', reposition);
        };
      }, []);
      return h('span', { style: { display: 'contents' } },
        h('button', { type: 'button', ref: trigger, 'aria-haspopup': 'dialog', 'aria-expanded': !!view,
          title: '查看 Pixel 钱包与充值', onClick: () => {
            if (view) return close();
            cache.open = true;
            popup.current.showPopover({ source: trigger.current });
            place();
            popup.current.focus();
            void refresh();
          }, style: { ...button, ...quiet, fontSize: 12, padding: 0, fontWeight: 500, fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0, maxWidth: 'min(28vw, 140px)' } }, text),
        h('section', { ref: popup, popover: 'auto', role: 'dialog', 'aria-label': 'Pixel 钱包', tabIndex: -1,
          style: { position: 'fixed', inset: 'auto', margin: 0, boxSizing: 'border-box', width: 'min(338px, calc(100vw - 16px))',
            maxHeight: 'calc(100dvh - 16px)', overflow: 'auto', padding: 16, borderRadius: 14,
            background: 'var(--dsw-alias-background-primary, Canvas)', color: 'var(--dsw-alias-label-primary, CanvasText)',
            boxShadow: '0 8px 36px #0002', border: '1px solid color-mix(in srgb,currentColor 15%,transparent)',
            fontSize: 13, lineHeight: 1.55, fontVariantNumeric: 'tabular-nums', whiteSpace: 'normal' } },
          h('div', { style: line }, h('strong', { style: { flex: 1 } }, 'Pixel 钱包'),
            h('button', { type: 'button', style: button, disabled: !!view?.loading, onClick: () => void refresh(true), 'aria-busy': !!view?.loading },
              view?.loading && h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', 'aria-hidden': true, style: { marginRight: 4 } },
                h('circle', { cx: 8, cy: 8, r: 6, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeDasharray: '26 12' },
                  h('animateTransform', { attributeName: 'transform', type: 'rotate', from: '0 8 8', to: '360 8 8', dur: '1s', repeatCount: 'indefinite' }))), '刷新'),
            h('button', { type: 'button', style: button, onClick: () => { close(); trigger.current.focus(); } }, '关闭')),
          h('div', { style: { ...line, margin: '8px 0 14px' } }, h('strong', { style: { fontSize: 19 } }, text),
            link('wallet', '去充值 ↗', { padding: '5px 12px', borderRadius: 9, background: 'Highlight', color: 'HighlightText', textDecoration: 'none' })),
          view && h('div', { role: 'status', style: { ...quiet, fontSize: 12, marginBottom: 6 } },
            stale && '余额未更新 · ', view.failed && '更新失败 · ', view.at ? `账单更新于 ${clock.format(view.at)}` : view.loading ? '账单更新中' : ''),
          view && details(view.state ? view : { state: 'local' }),
          view?.previous && h('details', { style: { marginTop: 8 } },
            h('summary', { style: { ...quiet, cursor: 'pointer' } }, `上次账单 · ${clock.format(view.previous.at)}（非本次）`),
            details(view.previous.data)),
          h('div', { style: { ...line, marginTop: 14 } }, link('usage-logs/common', '使用明细 ↗', quiet), link('security', '日志令牌设置 ↗', quiet))));
    }

    function WalletBadge({ directory, store, connection, sessionId }) {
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
      return h(WalletButton, { key: JSON.stringify([sessionId, route, generation, data.epoch]),
        sessionId, store, connection, text: data.text, stale: data.stale });
    }

    return {
      inject: ['slots', 'connection', 'modelDirectories', 'remote'],
      apply(ctx) {
        const connection = ctx.get('connection');
        const directories = ctx.get('modelDirectories');
        const store = walletStore(connection.rpc);
        store.onStatus = fn => ctx.remote.$on('api-session/status', fn);
        ctx.effect(() => {
          const cleanups = [connection.generation.subscribe(store.reset), ...[
            'credentials/record-updated', 'credentials/reference-updated', 'llm/adapters-updated',
          ].map(event => ctx.remote.$on(event, store.reset))];
          return () => { for (const dispose of cleanups) dispose(); store.reset(); };
        }, 'pixel-wallet: cache lifetime');
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right', id: 'pixel-wallet-badge', order: 16,
          inject: sessionId => ({ sessionId, directory: directories.directoryFor(sessionId).store, store, connection }),
        }, WalletBadge));
      },
    };
  },
});
