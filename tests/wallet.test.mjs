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
  const events = new Map(), calls = [];
  const connection = { generation: { subscribe: () => () => {}, getSnapshot: () => 1 }, rpc: {
    call(channel, method, { action }, signal) {
      assert.equal(channel, '/pixel-codex-subscription');
      assert.equal(method, 'settings');
      calls.push(action);
      return action === 'status' ? account : balance(signal);
    },
  } };
  runInNewContext(readFileSync(new URL('../wallet/client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: x => { entry = x; } } },
    AbortController, AbortSignal, Date: { now: () => now },
  });
  assert.equal(entry.id, 'dsh-pixel-wallet-badge');
  const plugin = entry.factory(() => ({ useEffect() {}, useSyncExternalStore: (_, read) => read(), createElement: (...args) => args }));
  const directory = { subscribe() {}, getSnapshot: () => snapshot };
  plugin.apply({
    get: name => name === 'connection' ? connection : { directoryFor: () => ({ store: directory }) },
    remote: { $on: (event, cb) => { events.set(event, cb); return () => events.delete(event); } },
    effect: callback => callback(),
    slots: { inject: (_, cb) => cb(), register: (opts, fn) => { registration = opts; render = fn; } },
  });
  const props = registration.inject('session');
  return { ...props, calls, events, registration, render: () => render(props), advance: () => { now += 60_001; },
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
