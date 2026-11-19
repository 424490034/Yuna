/**
 * @jest-environment node
 */
// info Tern 会话测试：选择、断线重连、目标复核、过期目标拒绝与关闭

import { type TernTarget } from '../browserTernCore';
import { TernSession } from '../browserTernSessionCore';
import { TernWireClient } from '../browserTernWireCore';
import { startTernOperationsServer } from './helpers/ternOperationsServer';

/** 构造测试目标 */
function makeTargets(): TernTarget[] {
  return [
    { target: '7', title: 'Docs', url: 'https://example.com/docs', shown: true, driven: false },
    { target: '9', title: 'Mail', url: 'https://example.com/mail', shown: false, driven: true },
  ];
}

/** 组装真实客户端与会话 */
function makeSession(socketPath: string): { client: TernWireClient; session: TernSession } {
  /** 线路客户端 */
  const client = new TernWireClient({ socketPath });
  /** 被测会话 */
  const session = new TernSession({ client });
  return { client, session };
}

describe('TernSession 会话', () => {
  it('连接后列出目标并按编号选择', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { client, session } = makeSession(server.socketPath);
    try {
      /** 连接快照 */
      const snapshot = await session.connect();
      expect(snapshot.state).toBe('ready');
      expect(snapshot.targets.map((item) => item.target)).toEqual(['7', '9']);

      /** 选中的目标 */
      const target = await session.selectTarget('9');
      expect(target.title).toBe('Mail');
      expect(session.snapshot).toMatchObject({
        state: 'ready',
        selectedTarget: '9',
      });
    } finally {
      session.close();
      client.close();
      await server.close();
    }
  });

  it('按文本选择可见目标', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { session } = makeSession(server.socketPath);
    try {
      await session.connect();
      /** 文本选中的目标 */
      const target = await session.selectTarget('docs');
      expect(target.target).toBe('7');
    } finally {
      session.close();
      await server.close();
    }
  });

  it('未知目标以 target-not-found 拒绝', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { session } = makeSession(server.socketPath);
    try {
      await session.connect();
      await expect(session.selectTarget('404')).rejects.toMatchObject({
        code: 'target-not-found',
        target: '404',
      });
    } finally {
      session.close();
      await server.close();
    }
  });

  it('断线后自动重连并重试目标操作', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { session } = makeSession(server.socketPath);
    try {
      await session.connect();
      await session.selectTarget('7');
      server.dropNext('click');
      /** 重连后成功的点击目标 */
      const target = await session.clickTarget(undefined, { x: 5, y: 6 });
      expect(target.target).toBe('7');
      expect(session.snapshot.reconnects).toBe(1);
      expect(server.connectionCount()).toBe(2);
      expect(server.calls.filter((item) => item.op === 'click')).toHaveLength(2);
    } finally {
      session.close();
      await server.close();
    }
  });

  it('重连后目标消失则标记 stale 并拒绝旧编号', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { session } = makeSession(server.socketPath);
    try {
      await session.connect();
      await session.selectTarget('7');
      server.setTargets([makeTargets()[1]]);

      /** 重连后的过期快照 */
      const snapshot = await session.reconnect();
      expect(snapshot.state).toBe('stale');
      expect(snapshot.selectedTarget).toBeUndefined();
      expect(snapshot.staleReason).toContain('7');

      await expect(session.focusTarget('7')).rejects.toMatchObject({
        code: 'stale-target',
        target: '7',
      });
    } finally {
      session.close();
      await server.close();
    }
  });

  it('远端目标失效时清除选择并拒绝过期目标', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { session } = makeSession(server.socketPath);
    try {
      await session.connect();
      await session.selectTarget('7');
      server.failNext('type', 'unknown target 7');
      await expect(session.typeTarget(undefined, 'hello')).rejects.toMatchObject({
        code: 'stale-target',
        target: '7',
      });
      expect(session.snapshot).toMatchObject({ state: 'stale', selectedTarget: undefined });
    } finally {
      session.close();
      await server.close();
    }
  });

  it('未选择目标时目标操作以 no-selection 拒绝', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { session } = makeSession(server.socketPath);
    try {
      await session.connect();
      await expect(session.focusTarget()).rejects.toMatchObject({ code: 'no-selection' });
    } finally {
      session.close();
      await server.close();
    }
  });

  it('关闭会话后断开连接并回到 idle', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 会话句柄 */
    const { client, session } = makeSession(server.socketPath);
    try {
      await session.connect();
      session.close();
      expect(client.connected).toBe(false);
      expect(session.snapshot).toMatchObject({
        state: 'idle',
        selectedTarget: undefined,
        targets: [],
      });
    } finally {
      await server.close();
    }
  });
});
