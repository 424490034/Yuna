/**
 * OVNFS 会话归属协商与写入测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDaemonOvnfsClient, type OvnfsDaemonTransport } from '../checkoutTransport';
import { createInProcessOvnfsClient, type NewReply } from '../checkouts';
import { negotiateNewCheckoutSession, OVNFS_SESSION_FEATURE } from '../ovnfsSessionOwnership';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 写入文件并创建父目录 */
async function writeFile(root: string, relative: string, content: string): Promise<void> {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

/** 读取检出元数据 */
async function readMeta(checkoutDir: string): Promise<Record<string, unknown> | undefined> {
  const raw = await fs.readFile(path.join(checkoutDir, '.yuna-checkout.json'), 'utf8').catch(() => undefined);
  if (raw === undefined) return undefined;
  // 未收敛的解析结果
  const parsed: unknown = JSON.parse(raw);
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
}

/** 提取成功结果 */
function fulfilledValue<T>(result: PromiseSettledResult<T>): T {
  if (result.status !== 'fulfilled') throw new Error('期望成功结果');
  return result.value;
}

/** 构造新建检出回复 */
function newReply(name: string): NewReply {
  return {
    checkout: { name, path: `/checkouts/${name}`, base: '', created: '2026-01-01T00:00:00.000Z' },
  };
}

describe('新建检出会话协商', () => {
  it('对端支持 new.session 时写入会话', () => {
    // 协商结果
    const result = negotiateNewCheckoutSession({
      args: { dir: '/repo', name: 'wt-a' },
      session: '  sess-1  ',
      features: new Set([OVNFS_SESSION_FEATURE]),
    });
    expect(result.sessionApplied).toBe(true);
    expect(result.args).toEqual({ dir: '/repo', name: 'wt-a', session: 'sess-1' });
  });

  it('对端未声明特性时回退旧参数', () => {
    // 未声明特性的协商结果
    const unsupported = negotiateNewCheckoutSession({
      args: { dir: '/repo', name: 'wt-a' },
      session: 'sess-1',
      features: new Set<string>(),
    });
    expect(unsupported.sessionApplied).toBe(false);
    expect(unsupported.args).not.toHaveProperty('session');
    // 未提供特性集合的协商结果
    const missing = negotiateNewCheckoutSession({
      args: { dir: '/repo', name: 'wt-a' },
      session: 'sess-1',
    });
    expect(missing.sessionApplied).toBe(false);
    expect(missing.args).not.toHaveProperty('session');
  });

  it('空白会话不写入', () => {
    // 空白会话的协商结果
    const result = negotiateNewCheckoutSession({
      args: { dir: '/repo', name: 'wt-a' },
      session: '   ',
      features: new Set([OVNFS_SESSION_FEATURE]),
    });
    expect(result.sessionApplied).toBe(false);
    expect(result.args).not.toHaveProperty('session');
  });
});

describe('daemon 传输会话协商', () => {
  it('支持特性时发送会话字段', async () => {
    // daemon 收到的参数
    const received: Record<string, unknown>[] = [];
    const transport: OvnfsDaemonTransport = {
      features: async () => new Set([OVNFS_SESSION_FEATURE]),
      async call<T>(op: string, args: Record<string, unknown>): Promise<T> {
        received.push(args);
        if (op !== 'new') throw new Error(`未知操作：${op}`);
        return newReply('wt-daemon') as T;
      },
    };
    const client = createDaemonOvnfsClient(transport);
    const reply = await client.newCheckout({ dir: '/repo', name: 'wt-daemon', session: 'sess-1' });
    expect(reply.checkout.name).toBe('wt-daemon');
    expect(received[0]).toMatchObject({ dir: '/repo', name: 'wt-daemon', session: 'sess-1' });
  });

  it('不支持特性时剥离会话字段', async () => {
    // daemon 收到的参数
    const received: Record<string, unknown>[] = [];
    const transport: OvnfsDaemonTransport = {
      features: async () => new Set<string>(),
      async call<T>(op: string, args: Record<string, unknown>): Promise<T> {
        if (args.session !== undefined) throw new Error('未知字段 session');
        received.push(args);
        if (op !== 'new') throw new Error(`未知操作：${op}`);
        return newReply('wt-legacy') as T;
      },
    };
    const client = createDaemonOvnfsClient(transport);
    const reply = await client.newCheckout({ dir: '/repo', name: 'wt-legacy', session: 'sess-1' });
    expect(reply.checkout.name).toBe('wt-legacy');
    expect(received[0]).not.toHaveProperty('session');
  });

  it('未提供特性接口时按旧语义发送', async () => {
    // daemon 收到的参数
    const received: Record<string, unknown>[] = [];
    const transport: OvnfsDaemonTransport = {
      async call<T>(op: string, args: Record<string, unknown>): Promise<T> {
        if (args.session !== undefined) throw new Error('未知字段 session');
        received.push(args);
        if (op !== 'new') throw new Error(`未知操作：${op}`);
        return newReply('wt-plain') as T;
      },
    };
    const client = createDaemonOvnfsClient(transport);
    await client.newCheckout({ dir: '/repo', name: 'wt-plain', session: 'sess-1' });
    expect(received[0]).not.toHaveProperty('session');
  });
});

describe('进程内检出会话归属', () => {
  it('创建时写入归属并可从元数据与列表读取', async () => {
    const base = await tempDir('ovnfs-owner-write-');
    const source = path.join(base, 'source');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await writeFile(source, 'a.txt', 'a');
      const reply = await client.newCheckout({ dir: source, name: 'wt-own', session: 'sess-a' });
      expect(reply.checkout.session).toBe('sess-a');
      expect((await readMeta(reply.checkout.path))?.session).toBe('sess-a');
      const listed = await client.listCheckouts();
      expect(listed?.find((item) => item.name === 'wt-own')?.session).toBe('sess-a');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('跨会话复用同名检出明确冲突且不覆盖归属', async () => {
    const base = await tempDir('ovnfs-owner-conflict-');
    const source = path.join(base, 'source');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await writeFile(source, 'a.txt', 'a');
      const first = await client.newCheckout({ dir: source, name: 'wt-owned', session: 'sess-a' });
      await expect(client.newCheckout({ dir: source, name: 'wt-owned', session: 'sess-b' })).rejects.toMatchObject({
        code: 'session_conflict',
      });
      await expect(client.newCheckout({ dir: source, name: 'wt-owned' })).rejects.toMatchObject({
        code: 'session_conflict',
      });
      expect((await readMeta(first.checkout.path))?.session).toBe('sess-a');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('同会话重复创建返回已存在且不覆盖归属', async () => {
    const base = await tempDir('ovnfs-owner-repeat-');
    const source = path.join(base, 'source');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await writeFile(source, 'a.txt', 'a');
      const first = await client.newCheckout({ dir: source, name: 'wt-repeat', session: 'sess-a' });
      await expect(client.newCheckout({ dir: source, name: 'wt-repeat', session: 'sess-a' })).rejects.toMatchObject({
        code: 'exists',
      });
      expect((await readMeta(first.checkout.path))?.session).toBe('sess-a');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('并发创建同名检出仅一个成功且归属唯一', async () => {
    const base = await tempDir('ovnfs-owner-race-');
    const source = path.join(base, 'source');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await writeFile(source, 'a.txt', 'a');
      // 并发创建结果
      const results = await Promise.allSettled([
        client.newCheckout({ dir: source, name: 'wt-race', session: 'sess-a' }),
        client.newCheckout({ dir: source, name: 'wt-race', session: 'sess-b' }),
      ]);
      const succeeded = results.filter((item) => item.status === 'fulfilled');
      const failed = results.filter((item) => item.status === 'rejected');
      expect(succeeded).toHaveLength(1);
      expect(failed).toHaveLength(1);
      // 失败方的稳定错误码
      const failure = failed[0] as PromiseRejectedResult;
      const code = (failure.reason as { code?: string } | undefined)?.code;
      expect(['exists', 'session_conflict']).toContain(code);
      // 成功方写入的归属
      const winner = fulfilledValue(succeeded[0]);
      expect(winner.checkout.session).toBeDefined();
      expect((await readMeta(winner.checkout.path))?.session).toBe(winner.checkout.session);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
