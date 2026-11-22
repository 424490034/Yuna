import type { ModuleContext, ModuleOpen, ModuleTunnel, ModuleUnit } from '../services/daemon/unified/module';
import { agentMeshModule } from './meshAgentsModuleCore';
import type { MeshDown, MeshState, MeshUp } from './meshProtocolCore';

// info 空状态
function emptyState(): MeshState {
  return { sessionFile: null, status: 'unknown', agents: [] };
}

// info 测试用隧道（记录下行帧，可注入上行帧）
function makeTunnel(pid: number, connectionId: string) {
  // info 下行帧原文
  const sent: string[] = [];
  // info 上行数据入口
  let feed: ((chunk: Uint8Array) => void) | undefined;
  // info 关闭回调
  let close: (() => void) | undefined;
  const tunnel: ModuleTunnel = {
    client: { connectionId, pid, build: 'test' },
    send: (data) => {
      sent.push(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
      return true;
    },
    drained: async () => undefined,
    start: (onData, onClose) => {
      feed = onData;
      close = onClose;
    },
    close: () => close?.(),
  };
  return {
    tunnel,
    sent,
    // info 注入一条上行帧
    push(message: MeshUp | string): void {
      const line = typeof message === 'string' ? message : JSON.stringify(message);
      feed?.(Buffer.from(`${line}\n`, 'utf8'));
    },
    // info 模拟隧道断开
    drop(): void {
      close?.();
    },
  };
}

// info 解析下行帧列表
function parseDown(sent: string[]): MeshDown[] {
  return sent.map((line) => JSON.parse(line) as MeshDown);
}

// info 取最近一条指定类型下行帧
function lastOf<T extends MeshDown['t']>(sent: string[], type: T): Extract<MeshDown, { t: T }> | undefined {
  const messages = parseDown(sent);
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.t === type) {
      return message as Extract<MeshDown, { t: T }>;
    }
  }
  return undefined;
}

// info 打开一个独立房间
async function openRoom(): Promise<ModuleUnit> {
  const context: ModuleContext = {
    stateDir: '/tmp/mesh',
    changed: () => undefined,
    unit: () => undefined,
  };
  const request: ModuleOpen = {
    unitId: 'unit-1',
    scope: { kind: 'project', dir: '/proj' },
    key: 'room',
    params: undefined,
    client: { connectionId: 'open', pid: 0, build: 'test' },
  };
  return Promise.resolve(agentMeshModule.open(context, request));
}

describe('agentMeshModule', () => {
  it('模块元数据：kind/version 与租约策略', () => {
    expect(agentMeshModule.kind).toBe('agents');
    expect(agentMeshModule.version).toBe(2);
    expect(agentMeshModule.policy(undefined)).toEqual({
      hold: 'leases',
      idleMs: 0,
      onIdle: 'stop',
      restart: 'no',
      survive: 'none',
    });
  });

  it('握手：state 后收到含自身的 roster，其他实例收到 peer', async () => {
    const room = await openRoom();
    const a = makeTunnel(101, 'c-a');
    room.attach(a.tunnel, undefined);
    a.push({ t: 'state', state: emptyState() });
    expect(lastOf(a.sent, 'roster')?.peers.map((peer) => peer.pid)).toEqual([101]);

    const b = makeTunnel(102, 'c-b');
    room.attach(b.tunnel, undefined);
    b.push({ t: 'state', state: emptyState() });
    expect(lastOf(b.sent, 'roster')?.peers.map((peer) => peer.pid).sort()).toEqual([101, 102]);
    expect(lastOf(a.sent, 'peer')?.peer.pid).toBe(102);
  });

  it('路由：send 转发 deliver，回执按 id 路回发送方', async () => {
    const room = await openRoom();
    const a = makeTunnel(101, 'c-a');
    const b = makeTunnel(102, 'c-b');
    room.attach(a.tunnel, undefined);
    room.attach(b.tunnel, undefined);
    a.push({ t: 'state', state: emptyState() });
    b.push({ t: 'state', state: emptyState() });
    b.sent.length = 0;

    a.push({ t: 'send', id: 'm1', toPid: 102, to: 'sub-1', from: 'main', body: 'hi' });
    const deliver = lastOf(b.sent, 'deliver');
    expect(deliver).toMatchObject({ id: 'm1', fromPid: 101, from: 'main', to: 'sub-1', body: 'hi' });

    b.push({ t: 'receipt', id: 'm1', receipt: { to: 'sub-1', outcome: 'injected' } });
    expect(lastOf(a.sent, 'receipt')?.receipt).toEqual({ to: 'sub-1', outcome: 'injected' });
  });

  it('路由：未知 pid 与自发自收返回失败回执', async () => {
    const room = await openRoom();
    const a = makeTunnel(101, 'c-a');
    room.attach(a.tunnel, undefined);
    a.push({ t: 'state', state: emptyState() });

    a.push({ t: 'send', id: 'm1', toPid: 999, to: 'x', from: 'main', body: 'x' });
    expect(lastOf(a.sent, 'receipt')?.receipt.outcome).toBe('failed');

    a.push({ t: 'send', id: 'm2', toPid: 101, to: 'x', from: 'main', body: 'x' });
    expect(lastOf(a.sent, 'receipt')?.receipt.outcome).toBe('failed');
  });

  it('隔离：两个房间实例互不可见', async () => {
    const roomA = await openRoom();
    const roomB = await openRoom();
    const a = makeTunnel(201, 'c-a');
    const b = makeTunnel(202, 'c-b');
    roomA.attach(a.tunnel, undefined);
    roomB.attach(b.tunnel, undefined);
    a.push({ t: 'state', state: emptyState() });
    b.push({ t: 'state', state: emptyState() });

    a.push({ t: 'send', id: 'm1', toPid: 202, to: 'x', from: 'main', body: 'x' });
    expect(lastOf(a.sent, 'receipt')?.receipt.outcome).toBe('failed');
    expect(lastOf(b.sent, 'deliver')).toBeUndefined();
  });

  it('断开：清理名单并广播新 roster；坏行忽略', async () => {
    const room = await openRoom();
    const a = makeTunnel(301, 'c-a');
    const b = makeTunnel(302, 'c-b');
    room.attach(a.tunnel, undefined);
    room.attach(b.tunnel, undefined);
    a.push({ t: 'state', state: emptyState() });
    b.push({ t: 'state', state: emptyState() });
    a.sent.length = 0;

    b.push('not-json');
    b.drop();
    expect(lastOf(a.sent, 'roster')?.peers.map((peer) => peer.pid)).toEqual([301]);
    expect(room.pids()).toEqual([301]);
  });

  it('目标实例断开时给待回执发送方补失败回执', async () => {
    const room = await openRoom();
    const a = makeTunnel(501, 'c-a');
    const b = makeTunnel(502, 'c-b');
    room.attach(a.tunnel, undefined);
    room.attach(b.tunnel, undefined);
    a.push({ t: 'state', state: emptyState() });
    b.push({ t: 'state', state: emptyState() });
    a.push({ t: 'send', id: 'm1', toPid: 502, to: 'x', from: 'main', body: 'x' });
    expect(lastOf(b.sent, 'deliver')?.id).toBe('m1');

    b.drop();
    expect(lastOf(a.sent, 'receipt')?.receipt).toMatchObject({ outcome: 'failed' });
  });

  it('stop 关闭隧道并结算退出', async () => {
    const room = await openRoom();
    const a = makeTunnel(401, 'c-a');
    room.attach(a.tunnel, undefined);
    a.push({ t: 'state', state: emptyState() });
    await room.stop('shutdown');
    await expect(room.exited).resolves.toEqual({ exitCode: 0, reason: 'shutdown' });
    expect(room.pids()).toEqual([]);
  });
});

