/**
 * @jest-environment node
 */
// agents 模块端到端：房间名单、跨实例投递、连接崩溃与重连、空闲停止。

import { AGENT_MESH_KIND, AGENT_MESH_ROOM_KEY } from '../../../../irc/meshProtocolCore';
import {
  createHarness,
  disposeHarness,
  modulePids,
  TestTunnel,
  unitByKey,
  waitFor,
  type Harness,
} from './helpers/moduleE2eHarness';

// 房间往返与重连需要常规窗口
jest.setTimeout(20_000);

/** 判断是否为对象记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 查找指定类型的最近一条下行消息 */
function findOf(
  tunnel: TestTunnel,
  type: string,
  id?: string,
): Record<string, unknown> | undefined {
  const matches = tunnel.messages().filter(
    (message) => message.t === type && (id === undefined || message.id === id),
  );
  return matches[matches.length - 1];
}

/** 读取名单中的 pid 列表 */
function rosterPids(message: Record<string, unknown> | undefined): number[] {
  const peers = message?.peers;
  if (!Array.isArray(peers)) return [];
  return peers
    .filter(isRecord)
    .map((peer) => peer.pid)
    .filter((pid): pid is number => typeof pid === 'number');
}

/** 读取最近一条 peer 消息中的 pid */
function lastPeerPid(tunnel: TestTunnel): number | undefined {
  const message = findOf(tunnel, 'peer');
  return isRecord(message?.peer) && typeof message.peer.pid === 'number'
    ? message.peer.pid
    : undefined;
}

/** 构造实例状态上行消息 */
function stateLine(): string {
  return `${JSON.stringify({
    t: 'state',
    state: { sessionFile: null, status: 'idle', agents: [] },
  })}\n`;
}

describe('agents 模块端到端恢复', () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await disposeHarness(harness);
  });

  // 连接断开后名单收敛，重连后恢复广播；租约释放后房间停止并关闭隧道
  it('连接崩溃后收敛名单并支持重连', async () => {
    const opened = await harness.table.open(harness.connection, {
      kind: AGENT_MESH_KIND,
      scope: { kind: 'project', dir: harness.dir },
      key: AGENT_MESH_ROOM_KEY,
      policy: { idleMs: 40 },
      awaitReady: true,
    });
    expect(opened.unit.state).toBe('ready');
    const firstPid = 41_001;
    const secondPid = 41_002;
    const first = new TestTunnel({ connectionId: 'agent-a', pid: firstPid });
    const second = new TestTunnel({ connectionId: 'agent-b', pid: secondPid });
    await harness.table.attach(opened.unit.id, undefined, first);
    await harness.table.attach(opened.unit.id, undefined, second);

    first.push(stateLine());
    await waitFor(() => rosterPids(findOf(first, 'roster')).includes(firstPid));
    second.push(stateLine());
    await waitFor(() => rosterPids(findOf(second, 'roster')).length === 2);
    await waitFor(() => lastPeerPid(first) === secondPid);
    expect(modulePids(harness, opened.unit.id).sort()).toEqual([firstPid, secondPid]);

    first.push(
      `${JSON.stringify({
        t: 'send',
        id: 'm1',
        toPid: secondPid,
        to: 'B',
        from: 'A',
        body: '你好',
      })}\n`,
    );
    await waitFor(() => findOf(second, 'deliver', 'm1') !== undefined);
    expect(findOf(second, 'deliver', 'm1')).toMatchObject({
      fromPid: firstPid,
      body: '你好',
    });
    second.push(
      `${JSON.stringify({
        t: 'receipt',
        id: 'm1',
        receipt: { to: 'B', outcome: 'delivered' },
      })}\n`,
    );
    await waitFor(() => findOf(first, 'receipt', 'm1') !== undefined);

    second.close();
    await waitFor(() => rosterPids(findOf(first, 'roster')).join(',') === String(firstPid));
    expect(modulePids(harness, opened.unit.id)).toEqual([firstPid]);

    const reconnected = new TestTunnel({ connectionId: 'agent-c', pid: secondPid });
    await harness.table.attach(opened.unit.id, undefined, reconnected);
    reconnected.push(stateLine());
    await waitFor(() => lastPeerPid(first) === secondPid);
    expect(modulePids(harness, opened.unit.id).sort()).toEqual([firstPid, secondPid]);

    const logs = await harness.table.logs({
      op: 'logs',
      unit: opened.unit.id,
      lines: 50,
      head: true,
      follow: false,
      timeoutMs: 0,
    });
    expect(logs.text).toContain('peer joined');
    expect(unitByKey(harness, AGENT_MESH_ROOM_KEY)?.label).toBe('agent mesh');

    if (!opened.lease) throw new Error('expected lease');
    harness.table.release(harness.connection, opened.lease);
    await waitFor(() => unitByKey(harness, AGENT_MESH_ROOM_KEY)?.state === 'exited');
    expect(first.closed).toBe(true);
    expect(reconnected.closed).toBe(true);
  });
});
