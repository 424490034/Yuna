/**
 * @jest-environment node
 */
/**
 * pluginHostToolchain 单测 — 插件管线内置工具链解析（mise node 优先，系统 PATH 兜底）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** mise node 就绪开关（jest.mock 工厂闭包引用） */
const ensureMock = jest.fn<Promise<void>, []>();

// info mock binary 基础设施：miseNodeDir 指向临时目录（用例内替换内容）
const miseNodeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-toolchain-mise-'));

jest.mock('../../../../binary/binaryEnv', () => ({
  dedupePathSegments: (s: string) => s,
  getBinaryExecutionEnv: () => ({ MISE_DATA_DIR: '/mise' }),
  getBinarySearchDirs: () => ['/shims', '/bin'],
  getMiseNodeBinDir: () => miseNodeDir,
  getMiseNodeExecutablePath: () => path.join(miseNodeDir, process.platform === 'win32' ? 'node.exe' : 'node'),
}));

jest.mock('../../../../binary/binaryUnpacker', () => ({
  ensureMiseNodeReady: () => ensureMock(),
}));

import { pluginToolchainEnv, resolvePluginToolchainCommand } from '../pluginHostToolchain';

beforeEach(() => {
  ensureMock.mockReset().mockResolvedValue(undefined);
  // info 每用例清空 mise node 目录
  for (const name of fs.readdirSync(miseNodeDir)) {
    fs.rmSync(path.join(miseNodeDir, name), { recursive: true, force: true });
  }
});

afterAll(() => {
  fs.rmSync(miseNodeDir, { recursive: true, force: true });
});

describe('resolvePluginToolchainCommand', () => {
  it('内置 mise node 命中 npm.exe 时优先直执行', async () => {
    // info ensureHostToolchainReady 同时校验 node 本体与 npm：两者都需存在
    const nodeExt = process.platform === 'win32' ? 'node.exe' : 'node';
    fs.writeFileSync(path.join(miseNodeDir, nodeExt), 'stub', 'utf8');
    const ext = process.platform === 'win32' ? 'npm.exe' : 'npm';
    fs.writeFileSync(path.join(miseNodeDir, ext), 'stub', 'utf8');
    const resolved = await resolvePluginToolchainCommand('npm');
    expect(resolved.builtin).toBe(true);
    expect(path.dirname(resolved.command)).toBe(miseNodeDir);
    expect(resolved.env.MISE_DATA_DIR).toBe('/mise');
    expect(resolved.env.PATH.startsWith('/shims')).toBe(true);
    // info .exe 直执行免 shell（.cmd shim 必须 shell，否则 spawn EINVAL）
    expect(resolved.requiresShell).toBe(process.platform !== 'win32');
  });

  it('内置命中 npm.cmd 时标记需要 shell（Node ≥18.20 无 shell spawn .cmd 报 EINVAL）', async () => {
    if (process.platform !== 'win32') {
      return;
    }
    fs.writeFileSync(path.join(miseNodeDir, 'node.exe'), 'stub', 'utf8');
    fs.writeFileSync(path.join(miseNodeDir, 'npm.cmd'), 'stub', 'utf8');
    const resolved = await resolvePluginToolchainCommand('npm');
    expect(resolved.builtin).toBe(true);
    expect(resolved.command).toBe(path.join(miseNodeDir, 'npm.cmd'));
    expect(resolved.requiresShell).toBe(true);
  });

  it('mise node 未就绪时回退系统 PATH（.cmd 命中）', async () => {
    const fallbackDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-toolchain-path-'));
    try {
      const ext = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      fs.writeFileSync(path.join(fallbackDir, ext), 'stub', 'utf8');
      const saved = process.env.PATH;
      process.env.PATH = fallbackDir;
      try {
        const resolved = await resolvePluginToolchainCommand('npm');
        expect(resolved.builtin).toBe(false);
        expect(resolved.command).toBe(path.join(fallbackDir, ext));
        // info 兜底时子进程 PATH 仍前置内置目录（mise 工具可见）
        expect(resolved.env.PATH.startsWith('/shims')).toBe(true);
        // info 系统 PATH 的 .cmd shim 同样需要 shell
        expect(resolved.requiresShell).toBe(process.platform === 'win32');
      } finally {
        process.env.PATH = saved;
      }
    } finally {
      fs.rmSync(fallbackDir, { recursive: true, force: true });
    }
  });

  it('两路均未命中时回落裸命令名', async () => {
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      const resolved = await resolvePluginToolchainCommand('pnpm');
      expect(resolved.builtin).toBe(false);
      expect(resolved.command).toBe('pnpm');
    } finally {
      process.env.PATH = saved;
    }
  });

  it('内置目录缺 pnpm 时回退系统 PATH', async () => {
    const fallbackDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-toolchain-pnpm-'));
    try {
      const ext = process.platform === 'win32' ? 'pnpm.exe' : 'pnpm';
      fs.writeFileSync(path.join(fallbackDir, ext), 'stub', 'utf8');
      const saved = process.env.PATH;
      process.env.PATH = fallbackDir;
      try {
        const resolved = await resolvePluginToolchainCommand('pnpm');
        expect(resolved.builtin).toBe(false);
        expect(resolved.command).toBe(path.join(fallbackDir, ext));
      } finally {
        process.env.PATH = saved;
      }
    } finally {
      fs.rmSync(fallbackDir, { recursive: true, force: true });
    }
  });
});

describe('pluginToolchainEnv', () => {
  it('PATH 前置内置搜索目录与 mise node 目录', () => {
    const env = pluginToolchainEnv();
    const segments = env.PATH.split(path.delimiter);
    expect(segments.slice(0, 3)).toEqual(['/shims', '/bin', miseNodeDir]);
    expect(env.MISE_DATA_DIR).toBe('/mise');
  });
});
