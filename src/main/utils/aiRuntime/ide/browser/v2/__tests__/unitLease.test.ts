/**
 * @jest-environment node
 */
// info Browser Relay v2 单元租约测试：服务名生成、存活判定、租约复用与释放回收

import type {
  DaemonOperation,
  DaemonSnapshot,
  DaemonSpec,
} from '../../../services/daemon/protocolTypes';
import {
  createBrowserUnitLeaseManager,
  describeUnit,
  isLiveUnit,
  resolveRelayUnitMode,
  unitServiceName,
  type BrowserUnitDaemonPort,
} from '../unitLease';

/** 构造运行快照 */
function snapshot(
  name: string,
  state: DaemonSnapshot['state'] = 'ready',
  id = `${name}-1`,
): DaemonSnapshot {
  return {
    name,
    id,
    state,
    createdAt: 1,
    startedAt: 2,
    restartCount: 0,
    outputBytes: 0,
    persist: true,
    detached: false,
  };
}

/** 启动规格（不含名称） */
const spec: Omit<DaemonSpec, 'name'> = {
  application: 'chromium',
  args: ['--headless'],
  env: {},
  cwd: '/tmp',
  pty: false,
  restart: 'no',
  persist: true,
  detached: false,
};

/** 内存端口：按服务名记录操作并按需返回快照 */
class MemoryPort implements BrowserUnitDaemonPort {
  readonly operations: DaemonOperation[] = [];
  readonly daemons = new Map<string, DaemonSnapshot>();
  failStart = false;

  async request(operation: DaemonOperation): Promise<unknown> {
    this.operations.push(operation);
    if (operation.op === 'describe') {
      const daemon = this.daemons.get(operation.name);
      if (!daemon) {
        throw new Error('no such daemon');
      }
      return { op: 'describe', daemon };
    }
    if (operation.op === 'start') {
      if (this.failStart) {
        throw new Error('daemon unavailable');
      }
      const daemon = snapshot(operation.spec.name, 'starting');
      this.daemons.set(operation.spec.name, daemon);
      return { op: 'start', daemon };
    }
    if (operation.op === 'mode') {
      const daemon = this.daemons.get(operation.name);
      if (!daemon) {
        throw new Error('no such daemon');
      }
      const updated = { ...daemon, persist: operation.mode === 'persist' };
      this.daemons.set(operation.name, updated);
      return { op: 'mode', daemon: updated };
    }
    throw new Error(`unexpected ${operation.op}`);
  }
}

/** 统计指定操作次数 */
function count(operations: DaemonOperation[], op: DaemonOperation['op']): number {
  return operations.filter((entry) => entry.op === op).length;
}

/** 读取启动操作的来源归属 */
function startOwner(operation: DaemonOperation | undefined): string | undefined {
  return operation && operation.op === 'start' ? operation.owner : undefined;
}

/** 读取生命周期模式操作的模式 */
function modeOf(operation: DaemonOperation | undefined): string | undefined {
  return operation && operation.op === 'mode' ? operation.mode : undefined;
}

describe('Browser Relay v2 单元租约', () => {
  it('服务名稳定、合法且能区分不同键', () => {
    const identity = { kind: 'Chromium', scope: '/Work/App', key: 'default profile' };
    const name = unitServiceName(identity);
    expect(name).toBe(unitServiceName(identity));
    expect(name).toMatch(/^browser-[a-z0-9._-]+$/);
    expect(name.length).toBeLessThanOrEqual(48);
    expect(unitServiceName({ ...identity, key: 'other' })).not.toBe(name);
  });

  it('存活判定排除退出与失败状态', () => {
    expect(isLiveUnit(snapshot('a', 'ready'))).toBe(true);
    expect(isLiveUnit(snapshot('a', 'starting'))).toBe(true);
    expect(isLiveUnit(snapshot('a', 'exited'))).toBe(false);
    expect(isLiveUnit(snapshot('a', 'failed'))).toBe(false);
    expect(isLiveUnit(undefined)).toBe(false);
  });

  it('查询失败时返回 undefined 而不是抛错', async () => {
    const port = new MemoryPort();
    await expect(describeUnit(port, { kind: 'browser', scope: 's', key: 'k' })).resolves.toBeUndefined();
  });

  it('单元不存在时启动并持有租约，释放后交还空闲策略', async () => {
    const port = new MemoryPort();
    const manager = createBrowserUnitLeaseManager(port);
    const lease = await manager.acquire({
      identity: { kind: 'browser', scope: 'project', key: 'main' },
      spec,
      owner: 'chat-1',
    });
    expect(lease.adopted).toBe(false);
    expect(count(port.operations, 'start')).toBe(1);
    expect(startOwner(port.operations.find((entry) => entry.op === 'start'))).toBe('chat-1');
    await lease.release();
    expect(count(port.operations, 'mode')).toBe(1);
    expect(modeOf(port.operations.find((entry) => entry.op === 'mode'))).toBe('session');
    expect(manager.size()).toBe(0);
  });

  it('复用存活单元时不重启，释放也不改变空闲策略', async () => {
    const port = new MemoryPort();
    const manager = createBrowserUnitLeaseManager(port);
    await manager.acquire({ identity: { kind: 'browser', scope: 'p', key: 'k' }, spec });
    const firstStart = count(port.operations, 'start');
    const second = await manager.acquire({
      identity: { kind: 'browser', scope: 'p', key: 'k' },
      spec,
    });
    expect(second.adopted).toBe(true);
    expect(second.snapshot.id).toBe(`${unitServiceName({ kind: 'browser', scope: 'p', key: 'k' })}-1`);
    expect(count(port.operations, 'start')).toBe(firstStart);
    await second.release();
    expect(count(port.operations, 'mode')).toBe(0);
  });

  it('多个持有者共享同一单元时只在最后一个释放后回收', async () => {
    const port = new MemoryPort();
    const manager = createBrowserUnitLeaseManager(port);
    const identity = { kind: 'browser', scope: 'p', key: 'share' };
    const first = await manager.acquire({ identity, spec });
    const second = await manager.acquire({ identity, spec });
    await first.release();
    expect(count(port.operations, 'mode')).toBe(0);
    expect(manager.size()).toBe(1);
    await second.release();
    expect(count(port.operations, 'mode')).toBe(1);
    expect(manager.size()).toBe(0);
  });

  it('已存在的存活单元被采用，释放不关闭其他使用者', async () => {
    const port = new MemoryPort();
    const identity = { kind: 'browser', scope: 'p', key: 'k2' };
    const name = unitServiceName(identity);
    port.daemons.set(name, snapshot(name, 'ready', `${name}-9`));
    const manager = createBrowserUnitLeaseManager(port);
    const lease = await manager.acquire({
      identity: { kind: 'browser', scope: 'p', key: 'k2' },
      spec,
    });
    expect(lease.adopted).toBe(true);
    expect(count(port.operations, 'start')).toBe(0);
    await lease.release();
    expect(count(port.operations, 'mode')).toBe(0);
  });

  it('重复释放幂等，启动失败时抛出明确错误', async () => {
    const port = new MemoryPort();
    const manager = createBrowserUnitLeaseManager(port);
    const lease = await manager.acquire({ identity: { kind: 'b', scope: 'p', key: 'k' }, spec });
    await lease.release();
    await lease.release();
    expect(count(port.operations, 'mode')).toBe(1);

    port.failStart = true;
    await expect(
      manager.acquire({ identity: { kind: 'b', scope: 'p', key: 'k3' }, spec }),
    ).rejects.toThrow(/daemon/);
  });

  it('守护进程不可用时按旧 relay 回退', () => {
    expect(resolveRelayUnitMode({ daemonAvailable: true, legacyRelayAvailable: true })).toEqual({
      mode: 'daemon-unit',
      reason: 'daemon-ready',
    });
    expect(resolveRelayUnitMode({ daemonAvailable: false, legacyRelayAvailable: true })).toEqual({
      mode: 'legacy-relay',
      reason: 'daemon-missing',
    });
    expect(resolveRelayUnitMode({ daemonAvailable: false, legacyRelayAvailable: false })).toEqual({
      mode: 'unavailable',
      reason: 'no-relay',
    });
  });
});
