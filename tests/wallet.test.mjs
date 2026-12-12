import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const wrap = value => ({ ok: true, value });
const route = 'pixel-codex-subscription';
const status = (codex = true) => wrap({ ok: true, status: { configured: true, groups: {
  codex: { provider: route, registered: true, canConfigure: codex },
  api: { provider: 'pixel-api', registered: true, canConfigure: true },
} } });
const amount = (amount, currency = 'CNY') => wrap({ ok: true, balance: { scope: 'wallet', amount, currency } });
function fixture(balance, account = status()) {
  let entry, render, registration, snapshot = { routable: true, current: { provider: route } }, now = 1;
  const events = new Map(), calls = [], refs = [], cleanup = [];
  let index, view, mounted = false;
  const react = {
    useEffect(fn) { if (index !== undefined && !mounted) cleanup.push(fn()); },
    useSyncExternalStore: (_, read) => read(),
    useState: () => [view, value => { view = value; }],
    useRef: init => refs[index++] ??= { current: index === 3 ? init : { addEventListener() {}, removeEventListener() {}, style: {}, offsetWidth: 330, offsetHeight: 210,
      showPopover() {}, hidePopover() {}, focus() {}, getBoundingClientRect: () => ({ left: 30, top: 300 }) } },
    createElement: (...args) => args,
  };
  const connection = { generation: { subscribe: () => () => {}, getSnapshot: () => 1 }, rpc: {
    call(channel, method, { action }, signal) {
      assert.equal(channel, '/pixel-codex-subscription');
      assert.equal(method, 'settings');
      calls.push(action);
      return action === 'status' ? account : balance(signal);
    },
  } };
  runInNewContext(readFileSync(new URL('../wallet/client.js', import.meta.url), 'utf8'), {
    ResizeObserver: class { observe() {} disconnect() {} },
    window: { addEventListener() {}, removeEventListener() {}, __ModuleLoader__: { load: x => { entry = x; } } },
    setTimeout, clearTimeout, AbortController, AbortSignal, Date: { now: () => now },
  });
  assert.equal(entry.id, 'dsh-pixel-wallet-badge');
  const plugin = entry.factory(() => react);
  const directory = { subscribe() {}, getSnapshot: () => snapshot };
  plugin.apply({
    get: name => name === 'connection' ? connection : { directoryFor: () => ({ store: directory }) },
    remote: { $on: (event, cb) => { events.set(event, cb); return () => events.delete(event); } },
    effect: callback => callback(),
    slots: { inject: (_, cb) => cb(), register: (opts, fn) => { registration = opts; render = fn; } },
  });
  const props = registration.inject('session');
  function panel() {
    const el = render(props);
    if (!el) return null;
    index = 0;
    const tree = el[0](el[1]);
    mounted = true;
    index = undefined;
    return tree;
  }
  return { ...props, calls, events, registration, panel, unmount: () => cleanup.forEach(fn => fn()),
    key: id => render(registration.inject(id))?.[1].key,
    render: () => panel()?.[2] ?? null, advance: () => { now += 60_001; },
    select: provider => { snapshot = { routable: true, current: { provider } }; } };
}

test('Kimi-style slot shows a real zero; native and non-Pixel models hide it', async () => {
  const f = fixture(() => amount(0));
  assert.equal(f.registration.name, 'conversation.input.right');
  assert.equal(f.registration.order, 16);
  assert.equal(f.render(), null);
  await f.store.load();
  assert.match(f.render()[2], /^余额 [¥￥]0\.00$/);
  f.select('pixel-api');
  assert.match(f.render()[2], /0\.00/);
  for (const route of ['pixel-codex', 'openai-codex']) { f.select(route); assert.equal(f.render(), null); }
});

test('denied ownership never yields an amount and failures are not zero', async () => {
  const denied = fixture(() => assert.fail('unauthorized balance request'), wrap({ ok: false, code: 'ACCESS_DENIED' }));
  await denied.store.load();
  assert.deepEqual(denied.calls, ['status']);
  assert.equal(denied.render(), null);
  const foreign = fixture(() => amount(42), status(false));
  await foreign.store.load();
  assert.equal(foreign.render(), null);
  const fail = fixture(() => { throw Error('internal detail'); });
  await fail.store.load();
  assert.equal(fail.render()[2], '余额不可用');
});

test('concurrent requests coalesce and expired cache refreshes on demand', async () => {
  const f = fixture(() => amount(12.34, 'USD'));
  const load = f.store.load();
  assert.equal(f.store.load(), load);
  await load;
  await f.store.load();
  assert.deepEqual(f.calls, ['status', 'balance']);
  assert.match(f.render()[2], /US\$12\.34|\$12\.34/);
  f.advance();
  await f.store.load();
  assert.deepEqual(f.calls, ['status', 'balance', 'status', 'balance']);
});

test('a credential event clears state and discards a late response', async () => {
  let release, aborted;
  const f = fixture(signal => new Promise(resolve => {
    release = resolve;
    signal.addEventListener('abort', () => { aborted = true; });
  }));
  const first = f.store.load();
  await new Promise(resolve => setImmediate(resolve));
  f.events.get('credentials/record-updated')();
  assert.equal(aborted, true);
  release(amount(33));
  await first;
  assert.equal(f.render(), null);
});

const tick = () => new Promise(resolve => setImmediate(resolve));
test('fresh reopen skips requests; expired refresh keeps data on failure, clears on denial', async () => {
  let n=0;
  const f=await opened(()=>{
    if (++n===2) throw Error();
    return wallet(n===1?{state:'ok',latest:{room:'room-18'}}:{state:'denied'});
  });
  const reopen=()=>{ f.panel()[3][2][4][1].onClick(); f.render()[1].onClick(); };
  reopen();
  assert.equal(n,1);
  assert.match(JSON.stringify(f.panel()),/账单更新于/);
  f.advance(); reopen();
  assert.match(JSON.stringify(f.panel()),/room-18/);
  await tick();
  assert.match(JSON.stringify(f.panel()),/更新失败.*room-18/);
  f.panel()[3][2][3][1].onClick(); await tick();
  assert.doesNotMatch(JSON.stringify(f.panel()),/room-18|账单更新于/);
  assert.equal(n,3);
});

async function opened(reply) {
  const f = fixture(() => amount(9.35));
  await f.store.load();
  const call = f.connection.rpc.call;
  f.connection.rpc.call = (channel, method, body, signal) => {
    if (body.action === 'walletLocal') return wallet({state:'local', latest:{model:'local-model', input:20, cached:10}});
    if (body.action !== 'wallet') return call(channel, method, body, signal);
    f.request = { channel, method, ...body, signal };
    return reply(signal);
  };
  f.render()[1].onClick();
  assert.match(JSON.stringify(f.panel()), /账单更新中/);
  await tick();
  return f;
}
const wallet = data => wrap({ ok: true, wallet: data });
test('wallet opens only on click, displays yuan, cache ratio and fixed external destinations', async () => {
  const f = await opened(() => wallet({ state: 'ok', latest: { model: 'astra', room: 'room-89', effort: 'high',
    input: 200, cached: 125, output: 50, fee: 0.000002 }, session: 2.34, matched: 3, total: 5, today: 0, month: 7.89 }));
  const { signal, ...request } = f.request;
  assert.deepEqual(request, { channel: '/pixel-codex-subscription', method: 'settings', action: 'wallet', sessionId: 'session' });
  assert.deepEqual(f.calls, ['status', 'balance']);
  const text = JSON.stringify(f.panel());
  for (const expected of ['room-89', 'astra · high', '62.5%', '200 / 125 / 50', '0.000002', '2.34', '3/5 笔', '0.00', '7.89', '北京时间']) assert.ok(text.includes(expected), expected);
  assert.deepEqual([...text.matchAll(/"href":"([^"]+)"/g)].map(m => m[1]), ['https://api.ai-pixel.online/wallet', 'https://api.ai-pixel.online/usage-logs/common', 'https://api.ai-pixel.online/security']);
  assert.equal(text.match(/noopener noreferrer/g).length, 3);
  f.panel()[3][2][3][1].onClick();
  await tick();
  assert.equal(signal.aborted, true);
  assert.equal(f.calls.length, 4);
});

test('unknown cache and missing or denied logs are never presented as zero', async () => {
  for (const [state, expected] of [['needs_token', '配置'], ['denied', '被拒绝'], ['unavailable', '暂不可用']]) {
    const f = await opened(() => wallet({ state, latest: { input: 0, cached: 0 }, total: 2, matched: 0, session: 0 }));
    const text = JSON.stringify(f.panel());
    assert.ok(text.includes(expected));
    assert.doesNotMatch(text, /0\.0%|[¥￥]0\.00/);
  }
  const f = await opened(() => Promise.reject(Error('unsafe secret')));
  assert.doesNotMatch(JSON.stringify(f.panel()), /unsafe secret/);
  assert.match(JSON.stringify(f.panel()), /暂不可用/);
});

test('local first, close keeps work for reopening, unmount cancels; identity resets the panel', async () => {
  for (const action of ['close', 'unmount']) {
    let release;
    const f = await opened(() => new Promise(resolve => { release = resolve; }));
    const key = f.key('session');
    assert.notEqual(key, f.key('other'));
    f.select('pixel-api');
    assert.notEqual(key, f.key('session'));
    f.select(route);
    if (action === 'close') f.panel()[3][2][4][1].onClick();
    else f.unmount();
    assert.equal(f.request.signal.aborted, action === 'unmount');
    if (action === 'close') {
      const original = f.request;
      f.render()[1].onClick();
      assert.equal(original, f.request);
      assert.match(JSON.stringify(f.panel()), /local-model/);
      f.panel()[3][2][4][1].onClick();
    }
    release(wallet({ state: 'ok', latest: { room: 'room-987' } }));
    await tick();
    assert.doesNotMatch(JSON.stringify(f.panel()), /room-987/);
    f.events.get('credentials/record-updated')();
    await f.store.load();
    assert.notEqual(key, f.key('session'));
    f.connection.generation.getSnapshot = () => 0;
    assert.equal(f.render(), null);
  }
});
