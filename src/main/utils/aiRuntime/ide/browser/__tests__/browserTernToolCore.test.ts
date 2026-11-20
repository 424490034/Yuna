/**
 * @jest-environment node
 */
// info Tern 工具桥核心测试：动作映射、结构化成功/失败、过期目标与远端错误

import { type TernTarget } from '../browserTernCore';
import {
  createTernToolBridge,
  type TernToolBridge,
} from '../browserTernToolCore';
import { TernSession } from '../browserTernSessionCore';
import { TernWireClient } from '../browserTernWireCore';
import {
  startTernOperationsServer,
  type TernOperationsServerHandle,
} from './helpers/ternOperationsServer';

/** 构造测试目标 */
function makeTargets(): TernTarget[] {
  return [
    { target: '7', title: 'Docs', url: 'https://example.com/docs', shown: true, driven: false },
    { target: '9', title: 'Mail', url: 'https://example.com/mail', shown: false, driven: true },
  ];
}

/** 本用例共享的真实服务、线路客户端与工具桥 */
let server: TernOperationsServerHandle;
/** 线路客户端 */
let client: TernWireClient;
/** 被测工具桥 */
let bridge: TernToolBridge;

beforeEach(async () => {
  server = await startTernOperationsServer({ targets: makeTargets() });
  client = new TernWireClient({ socketPath: server.socketPath });
  bridge = createTernToolBridge(new TernSession({ client }));
});

afterEach(async () => {
  bridge.close();
  client.close();
  await server.close();
});

describe('Tern 工具桥动作', () => {
  it('status 返回真实面板状态', async () => {
    /** 状态结果 */
    const result = await bridge.run({ action: 'status' });
    expect(result).toMatchObject({
      ok: true,
      action: 'status',
      status: { ready: true, pane: 3, version: 'test', targetCount: 2 },
    });
    expect(server.calls.map((item) => item.op)).toEqual(['status']);
  });

  it('tabs 与 targets 返回真实目标列表', async () => {
    /** tabs 结果 */
    const tabs = await bridge.run({ action: 'tabs' });
    expect(tabs).toMatchObject({
      ok: true,
      action: 'tabs',
      targets: [
        { target: '7', title: 'Docs', url: 'https://example.com/docs' },
        { target: '9', title: 'Mail', url: 'https://example.com/mail' },
      ],
    });
    /** targets 结果 */
    const targets = await bridge.run({ action: 'targets' });
    expect(targets).toMatchObject({ ok: true, action: 'targets' });
    expect(server.calls.map((item) => item.op)).toEqual(['targets', 'targets']);
  });

  it('select 与 open 作用于真实目标', async () => {
    /** 选择结果 */
    const selected = await bridge.run({ action: 'select', target: '7' });
    expect(selected).toMatchObject({
      ok: true,
      action: 'select',
      target: { target: '7', title: 'Docs' },
      selectedTarget: '7',
      state: 'ready',
    });

    /** 打开结果 */
    const opened = await bridge.run({
      action: 'open',
      target: '9',
      url: 'https://example.com/next',
    });
    expect(opened).toMatchObject({
      ok: true,
      action: 'open',
      target: { target: '9', url: 'https://example.com/next' },
    });
    expect(server.targets[1]).toMatchObject({ target: '9', url: 'https://example.com/next' });
  });

  it('click、type、key、focus、close 发送真实目标操作', async () => {
    await bridge.run({ action: 'click', target: '7', x: 12, y: 34 });
    await bridge.run({ action: 'type', target: '7', text: 'hello' });
    await bridge.run({ action: 'key', target: '7', key: 'Enter' });
    await bridge.run({ action: 'focus', target: '9' });
    await bridge.run({ action: 'close', target: '9' });

    /** 过滤首次目标解析请求后的动作序列 */
    const calls = server.calls.filter((item) => item.op !== 'targets');
    expect(calls).toEqual([
      expect.objectContaining({ op: 'click', target: '7', x: 12, y: 34 }),
      expect.objectContaining({ op: 'type', target: '7', text: 'hello' }),
      expect.objectContaining({ op: 'key', target: '7', key: 'Enter' }),
      expect.objectContaining({ op: 'focus', target: '9' }),
      expect.objectContaining({ op: 'close', target: '9' }),
    ]);
  });
});

describe('Tern 工具桥错误', () => {
  it('未知目标返回 target-not-found 且不合成目标', async () => {
    /** 选择结果 */
    const result = await bridge.run({ action: 'select', target: '404' });
    expect(result).toMatchObject({
      ok: false,
      action: 'select',
      error: { code: 'target-not-found', target: '404' },
    });
    expect(server.calls.map((item) => item.op)).toEqual(['targets']);
  });

  it('未选择目标时目标操作返回 no-selection', async () => {
    /** 聚焦结果 */
    const result = await bridge.run({ action: 'focus' });
    expect(result).toMatchObject({
      ok: false,
      action: 'focus',
      error: { code: 'no-selection' },
    });
    expect(server.calls.map((item) => item.op)).toEqual(['targets']);
  });

  it('非法动作与缺失入参返回 invalid 错误且不发请求', async () => {
    /** 非法动作结果 */
    const action = await bridge.run({ action: 'dance' });
    /** 缺失坐标结果 */
    const point = await bridge.run({ action: 'click', target: '7', x: 1 });
    /** 空文本结果 */
    const text = await bridge.run({ action: 'type', target: '7', text: '   ' });
    /** 空按键结果 */
    const key = await bridge.run({ action: 'key', target: '7', key: ' ' });
    /** 空查询结果 */
    const select = await bridge.run({ action: 'select', target: '  ' });

    expect(action).toMatchObject({ ok: false, error: { code: 'invalid-action' } });
    expect(point).toMatchObject({ ok: false, error: { code: 'invalid-input' } });
    expect(text).toMatchObject({ ok: false, error: { code: 'invalid-input' } });
    expect(key).toMatchObject({ ok: false, error: { code: 'invalid-input' } });
    expect(select).toMatchObject({ ok: false, error: { code: 'invalid-input' } });
    expect(server.calls).toHaveLength(0);
  });

  it('远端错误映射为 operation-failed', async () => {
    await bridge.run({ action: 'select', target: '7' });
    server.failNext('click', 'remote boom');
    /** 点击结果 */
    const result = await bridge.run({ action: 'click', target: '7', x: 1, y: 2 });
    expect(result).toMatchObject({
      ok: false,
      action: 'click',
      error: { code: 'operation-failed', message: expect.stringContaining('remote boom') },
    });
  });

  it('重连后消失的目标返回 stale-target', async () => {
    await bridge.run({ action: 'select', target: '7' });
    server.setTargets([makeTargets()[1]]);
    await bridge.session.reconnect();
    /** 过期点击结果 */
    const result = await bridge.run({ action: 'click', target: '7', x: 1, y: 2 });
    expect(result).toMatchObject({
      ok: false,
      action: 'click',
      error: { code: 'stale-target', target: '7' },
    });
    expect(bridge.session.snapshot.state).toBe('stale');
  });

  it('连接关闭后返回 not-connected', async () => {
    await bridge.run({ action: 'status' });
    await server.close();
    /** 断连状态结果 */
    const result = await bridge.run({ action: 'status' });
    expect(result).toMatchObject({
      ok: false,
      action: 'status',
      error: { code: 'not-connected' },
    });
  });
});
