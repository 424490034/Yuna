/**
 * @jest-environment node
 */
// info Tern 面板探测测试：环境识别、停用开关、套接字校验与目标选择

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseTernTargetQuery,
  probeTernCapability,
  selectTernTarget,
  type TernTarget,
} from '../browserTernCore';

/** 创建测试用临时目录 */
async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'yuna-tern-'));
}

/** 构造测试用 Tern 套接字地址（Windows 使用命名管道形态） */
function testSocketPath(dir: string): string {
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\yuna-tern-test-${process.pid}`;
  }
  return join(dir, 'tern.sock');
}

/** 在 POSIX 上启动真实 Unix 域套接字 */
async function startUnixSocket(socketPath: string): Promise<Server> {
  const server = createServer();
  await new Promise<void>((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(socketPath, resolvePromise);
  });
  return server;
}

/** 关闭测试套接字服务 */
async function stopUnixSocket(server: Server): Promise<void> {
  await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
}

describe('probeTernCapability', () => {
  it('环境变量缺失时报告不在 Tern 面板', async () => {
    const result = await probeTernCapability({ env: {} });

    expect(result).toMatchObject({
      kind: 'tern',
      available: false,
      reason: 'not-in-tern-pane',
      stale: false,
    });
  });

  it('显式停用开关优先于面板环境', async () => {
    const result = await probeTernCapability({
      env: {
        TERN_PANE: '12',
        TERN_PANE_SOCKET: '\\\\.\\pipe\\yuna-tern-disabled',
        YUNA_BROWSER_TERN: 'off',
      },
    });

    expect(result).toMatchObject({
      available: false,
      reason: 'disabled',
    });
  });

  it('面板环境与真实套接字都存在时可用', async () => {
    const dir = await makeTempDir();
    const socketPath = testSocketPath(dir);
    const server =
      process.platform === 'win32' ? null : await startUnixSocket(socketPath);
    try {
      const result = await probeTernCapability({
        env: { TERN_PANE: '12', TERN_PANE_SOCKET: socketPath },
      });

      expect(result).toMatchObject({
        kind: 'tern',
        available: true,
        pane: 12,
        socketPath,
        stale: false,
      });
      expect(result.reason).toBeUndefined();
    } finally {
      if (server) {
        await stopUnixSocket(server);
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('套接字路径不存在时报告 socket-missing 并标记 stale', async () => {
    const dir = await makeTempDir();
    try {
      const result = await probeTernCapability({
        env: {
          TERN_PANE: '7',
          TERN_PANE_SOCKET: join(dir, 'missing.sock'),
        },
      });

      expect(result).toMatchObject({
        available: false,
        reason: 'socket-missing',
        stale: true,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('面板编号非法时报告 invalid-pane', async () => {
    const result = await probeTernCapability({
      env: { TERN_PANE: 'not-a-number', TERN_PANE_SOCKET: '\\\\.\\pipe\\yuna' },
    });

    expect(result).toMatchObject({
      available: false,
      reason: 'invalid-pane',
    });
  });

  it('已有普通文件不是套接字时拒绝（POSIX）', async () => {
    if (process.platform === 'win32') {
      return;
    }
    const dir = await makeTempDir();
    try {
      const filePath = join(dir, 'plain.sock');
      await writeFile(filePath, 'not a socket');
      const result = await probeTernCapability({
        env: { TERN_PANE: '3', TERN_PANE_SOCKET: filePath },
      });

      expect(result).toMatchObject({
        available: false,
        reason: 'socket-not-a-socket',
        stale: true,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('Tern 目标解析与选择', () => {
  /** 构造测试块列表 */
  const targets: TernTarget[] = [
    {
      target: '3',
      title: 'Docs',
      url: 'https://docs.example.com/',
      shown: false,
      driven: true,
    },
    {
      target: '8',
      title: 'Docs home',
      url: 'https://example.com/docs',
      shown: true,
      driven: false,
    },
    {
      target: '12',
      title: 'Example',
      url: 'https://example.com/',
      shown: false,
      driven: false,
    },
  ];

  it('安全解析数字目标与文本目标', () => {
    expect(parseTernTargetQuery(' 12 ')).toEqual({ kind: 'id', id: 12 });
    expect(parseTernTargetQuery('  HTTPS://Example.com  ')).toEqual({
      kind: 'text',
      needle: 'https://example.com',
    });
    expect(parseTernTargetQuery('999999999999999999999')).toEqual({
      kind: 'text',
      needle: '999999999999999999999',
    });
    expect(parseTernTargetQuery('   ')).toEqual({ kind: 'empty' });
  });

  it('按编号精确选择并排除已被占用的目标', () => {
    const selection = selectTernTarget({ targets, target: '8', takenTargets: ['8'] });
    expect(selection.query).toEqual({ kind: 'id', id: 8 });
    expect(selection.matched).toBeUndefined();
    expect(selection.candidates).toEqual([]);
  });

  it('文本目标优先选择可见且未被脚本驱动的块', () => {
    const selection = selectTernTarget({ targets, target: 'docs' });

    expect(selection.matched?.target).toBe('8');
    expect(selection.candidates.map((item) => item.target)).toEqual(['3', '8']);
  });

  it('空目标不匹配但返回全部未占用候选', () => {
    const selection = selectTernTarget({ targets, target: '', takenTargets: ['12'] });

    expect(selection.query).toEqual({ kind: 'empty' });
    expect(selection.matched).toBeUndefined();
    expect(selection.candidates.map((item) => item.target)).toEqual(['3', '8']);
  });
});
