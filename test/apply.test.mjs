import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../lib/index.js';

/** 一个够用的假宿主：事件、注入、插槽注册都记下来，方便断言。 */
function fakeHost(services = {}) {
  const handlers = new Map();
  const effects = [];
  const slots = { panels: new Map(), strips: new Map(), notes: new Map() };
  const dshGo = {
    panel: (id, spec) => slots.panels.set(id, spec),
    strip: (id, fn) => slots.strips.set(id, fn),
    turnNote: (id, fn) => slots.notes.set(id, fn),
    refresh: () => {},
  };
  const ctx = {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {};
    },
    inject(names, fn) {
      if (names.includes('dshGo')) fn(Object.assign(Object.create(ctx), { dshGo }));
    },
    get(name) {
      return services[name];
    },
    effect(fn) {
      effects.push(fn());
    },
  };
  return { ctx, handlers, slots, emit: (name, ...args) => (handlers.get(name) ?? []).forEach((fn) => fn(...args)) };
}

const usage = { inputTokens: 1200, cacheReadTokens: 3000, cacheWriteTokens: 0, outputTokens: 800 };
const at = Date.UTC(2026, 10, 17, 19, 0, 0);

test('装上后注册三个插槽，且都能立刻给出数据', () => {
  const host = fakeHost();
  apply(host.ctx, { ledgerPath: null, now: () => at });
  assert.deepEqual([...host.slots.panels.keys()], ['island']);
  assert.deepEqual([...host.slots.strips.keys()], ['status']);
  assert.deepEqual([...host.slots.notes.keys()], ['cost']);

  const out = [];
  host.slots.strips.get('status')({ sessionId: 's1' }, (data) => out.push(data), { locale: 'zh' });
  assert.equal(out.at(-1).text, '空闲 · 今日 ¥0.00');
});

test('一轮跑完后状态条变为已完成、带上下文与费用，面板同源', () => {
  const host = fakeHost();
  apply(host.ctx, { ledgerPath: null, now: () => at + 5000 });
  const session = { id: 's1' };
  host.emit('session/event', session, { seq: 1, time: at, type: 'turn/start', data: { turn: 1 } });
  host.emit('session/event', session, { seq: 2, time: at, type: 'request/context', data: { contextWindow: 1000000 } });
  host.emit('session/event', session, { seq: 3, time: at + 1, type: 'model/selection', data: { model: 'deepseek-flash' } });
  host.emit('session/event', session, { seq: 4, time: at + 2, type: 'assistant/message', data: { usage } });
  host.emit('session/event', session, { seq: 5, time: at + 3, type: 'turn/end', data: { reason: { kind: 'completed' } } });

  const strip = [];
  host.slots.strips.get('status')({ sessionId: 's1' }, (data) => strip.push(data), { locale: 'zh' });
  const last = strip.at(-1);
  assert.match(last.text, /^已完成/);
  assert.match(last.text, /¥0\.004$/);
  assert.equal(last.icon, 'check');

  const data = [];
  host.slots.panels.get('island').data({ sessionId: 's1' }, (d) => data.push(d), { locale: 'zh' });
  const panel = data.at(-1);
  assert.equal(panel.stateLabel, '已完成');
  assert.equal(panel.today.turns, '1');
  assert.equal(panel.today.tokens, '5K');
  assert.equal(panel.ctx.caption, '4.2K / 1M');
  assert.equal(panel.models[0].title, 'deepseek-flash');

  const notes = [];
  host.slots.notes.get('cost')({ sessionId: 's1' }, (n) => notes.push(n), { locale: 'zh' });
  assert.ok(notes.at(-1)['1']);
  assert.match(notes.at(-1)['1'].text, /^¥0\.0/);
});

test('没有对话时面板也拿得到数据（全部功能页）', () => {
  const host = fakeHost();
  apply(host.ctx, { ledgerPath: null, now: () => at });
  const data = [];
  host.slots.panels.get('island').data({}, (d) => data.push(d), { locale: 'en' });
  assert.equal(data.at(-1).stateLabel, 'Idle');
  assert.equal(data.at(-1).today.cost, '¥0.00');
});

/** 宿主侧上下文压力：只给 agents 和要测的压力服务，别的服务都缺席。 */
const pressureHost = (services) =>
  fakeHost({
    agents: { get: (id) => (id === 's1' ? { session: { id: 's1' } } : undefined) },
    ...services,
  });

const panelOf = (host, scope = { sessionId: 's1' }) => {
  const data = [];
  host.slots.panels.get('island').data(scope, (d) => data.push(d), { locale: 'zh' });
  return data.at(-1);
};

test('DSH 0.3：上下文占用读 tokenMeter.contextPressure，不再碰已弃用的投影接口', () => {
  let reads = 0;
  const host = pressureHost({
    tokenMeter: {
      contextPressure: () => {
        reads += 1;
        return { pressureTokens: 750000, contextWindow: 1000000 };
      },
    },
    sessionProjections: {
      stateOf: () => {
        throw new Error('0.3 上不该再读 sessionProjections.stateOf');
      },
    },
  });
  apply(host.ctx, { ledgerPath: null, now: () => at + 5000 });
  host.emit('session/event', { id: 's1' }, { seq: 1, time: at, type: 'request/context', data: { contextWindow: 1000000 } });

  const panel = panelOf(host);
  assert.ok(reads > 0, '应该问过 tokenMeter');
  assert.equal(panel.ctx.percent, 75);
  assert.equal(panel.ctx.caption, '750K / 1M');
});

test('旧宿主没有 tokenMeter 时退回 sessionProjections', () => {
  const host = pressureHost({
    sessionProjections: { stateOf: () => ({ pressureTokens: 250000, contextWindow: 500000 }) },
  });
  apply(host.ctx, { ledgerPath: null, now: () => at + 5000 });
  host.emit('session/event', { id: 's1' }, { seq: 1, time: at, type: 'request/context', data: { contextWindow: 500000 } });

  const panel = panelOf(host);
  assert.equal(panel.ctx.percent, 50);
  assert.equal(panel.ctx.caption, '250K / 500K');
});

test('压力服务报错或缺席时用自己数的事件，不影响其他数字', () => {
  const broken = pressureHost({
    tokenMeter: {
      contextPressure: () => {
        throw new Error('宿主投影还没准备好');
      },
    },
  });
  apply(broken.ctx, { ledgerPath: null, now: () => at + 5000 });
  broken.emit('session/event', { id: 's1' }, { seq: 1, time: at, type: 'turn/start', data: { turn: 1 } });
  broken.emit('session/event', { id: 's1' }, { seq: 2, time: at, type: 'request/context', data: { contextWindow: 1000000 } });
  broken.emit('session/event', { id: 's1' }, { seq: 3, time: at + 1, type: 'assistant/message', data: { usage } });
  broken.emit('session/event', { id: 's1' }, { seq: 4, time: at + 2, type: 'turn/end', data: { reason: { kind: 'completed' } } });
  assert.equal(panelOf(broken).ctx.caption, '4.2K / 1M');

  const bare = pressureHost({});
  apply(bare.ctx, { ledgerPath: null, now: () => at + 5000 });
  bare.emit('session/event', { id: 's1' }, { seq: 1, time: at, type: 'turn/start', data: { turn: 1 } });
  bare.emit('session/event', { id: 's1' }, { seq: 2, time: at, type: 'request/context', data: { contextWindow: 1000000 } });
  bare.emit('session/event', { id: 's1' }, { seq: 3, time: at + 1, type: 'assistant/message', data: { usage } });
  bare.emit('session/event', { id: 's1' }, { seq: 4, time: at + 2, type: 'turn/end', data: { reason: { kind: 'completed' } } });
  const panel = panelOf(bare);
  assert.equal(panel.ctx.caption, '4.2K / 1M');
  assert.equal(panel.today.tokens, '5K');
});

test('崩溃/重启后宿主补写的 interrupted 收尾按「已暂停」显示', () => {
  const host = fakeHost();
  apply(host.ctx, { ledgerPath: null, now: () => at + 5000 });
  host.emit('session/event', { id: 's1' }, { seq: 1, time: at, type: 'turn/start', data: { turn: 1 } });
  host.emit('session/event', { id: 's1' }, { seq: 2, time: at + 1, type: 'assistant/message', data: { usage } });
  host.emit('session/event', { id: 's1' }, { seq: 3, time: at + 2, type: 'turn/end', data: { reason: { kind: 'interrupted' } } });

  assert.equal(panelOf(host).stateLabel, '已暂停');
});
