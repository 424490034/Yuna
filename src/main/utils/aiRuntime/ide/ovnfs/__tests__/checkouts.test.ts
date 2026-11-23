/**
 * OVNFS 检出客户端测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gitIn } from '../../worktree/__tests__/helpers/gitTestHelper';
import { resolveOvnfsClient, type OvnfsDaemonTransport } from '../checkoutTransport';
import {
  checkoutStem,
  createInProcessOvnfsClient,
  OvnfsError,
  removeCheckout,
} from '../checkouts';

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

/** 读取必填字符串参数 */
function asString(value: unknown): string {
  if (typeof value !== 'string') throw new Error('参数必须为字符串');
  return value;
}

describe('checkoutStem', () => {
  it('归一为合法检出名片段', () => {
    expect(checkoutStem('Feature/New Thing!!', 40)).toBe('feature-new-thing-');
    expect(checkoutStem('---', 10)).toBe('');
    expect(checkoutStem('abcdef', 3)).toBe('abc');
  });
});

describe('进程内检出客户端', () => {
  it('真实复制源目录并列出与移除', async () => {
    const base = await tempDir('ovnfs-checkouts-');
    const source = path.join(base, 'source');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await writeFile(source, 'src/a.txt', 'alpha');
      await writeFile(source, 'src/nested/b.txt', 'beta');
      const reply = await client.newCheckout({ dir: source, name: 'wt-a' });
      expect(reply.checkout.name).toBe('wt-a');
      expect(await fs.readFile(path.join(reply.checkout.path, 'src', 'a.txt'), 'utf8')).toBe('alpha');
      const listed = await client.listCheckouts();
      expect(listed?.map((item) => item.name)).toEqual(['wt-a']);
      await removeCheckout(client, 'wt-a');
      await expect(fs.access(reply.checkout.path)).rejects.toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('重复名与非法名明确拒绝', async () => {
    const base = await tempDir('ovnfs-checkouts-reject-');
    const source = path.join(base, 'source');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await writeFile(source, 'a.txt', 'a');
      await client.newCheckout({ dir: source, name: 'wt-b' });
      await expect(client.newCheckout({ dir: source, name: 'wt-b' })).rejects.toMatchObject({
        code: 'exists',
      });
      await expect(client.newCheckout({ dir: source, name: 'Bad Name' })).rejects.toMatchObject({
        code: 'invalid',
      });
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('移除不存在的检出视为成功', async () => {
    const base = await tempDir('ovnfs-checkouts-missing-');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await expect(removeCheckout(client, 'absent')).resolves.toBeUndefined();
      await expect(client.removeCheckout({ checkout: 'absent' })).rejects.toBeInstanceOf(OvnfsError);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('指定基线时切换真实 git 检出', async () => {
    const base = await tempDir('ovnfs-checkouts-rev-');
    const repo = path.join(base, 'repo');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'checkouts') });
    try {
      await fs.mkdir(repo, { recursive: true });
      gitIn(repo, ['init', '-b', 'main']);
      gitIn(repo, ['config', 'core.autocrlf', 'false']);
      gitIn(repo, ['config', 'user.name', 'Fixture']);
      gitIn(repo, ['config', 'user.email', 'fixture@example.com']);
      await writeFile(repo, 'tracked.txt', 'v1');
      gitIn(repo, ['add', '-A']);
      gitIn(repo, ['commit', '-m', 'init']);
      const head = gitIn(repo, ['rev-parse', 'HEAD']).trim();
      await writeFile(repo, 'tracked.txt', 'v2');
      const reply = await client.newCheckout({ dir: repo, name: 'wt-rev', rev: head });
      expect(await fs.readFile(path.join(reply.checkout.path, 'tracked.txt'), 'utf8')).toBe('v1');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('无 daemon 时解析为进程内回退', async () => {
    const base = await tempDir('ovnfs-checkouts-resolve-');
    const source = path.join(base, 'source');
    try {
      await writeFile(source, 'a.txt', 'a');
      const client = resolveOvnfsClient({ inProcess: { baseDir: path.join(base, 'checkouts') } });
      await client.newCheckout({ dir: source, name: 'wt-resolve' });
      const listed = await client.listCheckouts();
      expect(listed?.map((item) => item.name)).toEqual(['wt-resolve']);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('daemon 传输可用时走 unit/lease 通道', async () => {
    const base = await tempDir('ovnfs-checkouts-daemon-');
    const source = path.join(base, 'source');
    const inner = createInProcessOvnfsClient({ baseDir: path.join(base, 'inner') });
    const transport: OvnfsDaemonTransport = {
      async call<T>(op: string, args: Record<string, unknown>): Promise<T> {
        if (op === 'new') {
          return (await inner.newCheckout({
            dir: asString(args.dir),
            name: asString(args.name),
          })) as T;
        }
        if (op === 'ls') return { checkouts: await inner.listCheckouts() } as T;
        if (op === 'rm') {
          await inner.removeCheckout({ checkout: asString(args.checkout) });
          return {} as T;
        }
        throw new Error(`未知 daemon 操作：${op}`);
      },
    };
    try {
      await writeFile(source, 'a.txt', 'a');
      const client = resolveOvnfsClient({
        daemon: transport,
        inProcess: { baseDir: path.join(base, 'fallback') },
      });
      const reply = await client.newCheckout({ dir: source, name: 'wt-daemon' });
      expect(reply.checkout.name).toBe('wt-daemon');
      expect(reply.checkout.path).toContain('inner');
      const listed = await client.listCheckouts();
      expect(listed?.map((item) => item.name)).toEqual(['wt-daemon']);
      await removeCheckout(client, 'wt-daemon');
      await expect(fs.access(reply.checkout.path)).rejects.toBeDefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('支持含空格的检出根路径', async () => {
    const base = await tempDir('ovnfs checkout space-');
    const source = path.join(base, 'source dir');
    const client = createInProcessOvnfsClient({ baseDir: path.join(base, 'check out') });
    try {
      await writeFile(source, 'a.txt', 'a');
      const reply = await client.newCheckout({ dir: source, name: 'wt-space' });
      expect(await fs.readFile(path.join(reply.checkout.path, 'a.txt'), 'utf8')).toBe('a');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
