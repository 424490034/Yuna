/**
 * Super Agent 加载器服务测试：未配置时不启动、校验失败进入失败态。
 * @jest-environment node
 */
import fs from 'node:fs';
import * as childProcess from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

jest.mock('../../nodeServer/io', () => ({ store: { get: () => 0 } }));
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../routerWin/ide/yunaQuitState', () => ({
  isYunaQuitInProgress: () => false,
}));
jest.mock('../../osa/serverHost/osaConfigBridge', () => ({
  lastOsaKeyEnv: () => ({}),
  syncOsaConfigFromIde: jest.fn(async () => undefined),
}));
jest.mock('../../nodeServer/server/ideAsync/osaIdeBridge', () => ({
  newIdeBridgeToken: () => 'test-token',
}));
jest.mock('node:child_process', () => {
  const actual = jest.requireActual('node:child_process');
  return { ...actual, spawn: jest.fn() };
});

import { SuperAgentConfigStore } from '../SuperAgentConfigStore';
import { SuperAgentService } from '../SuperAgentService';

describe('SuperAgentService', () => {
  it('没有配置模块时保持未配置且不调用解析器', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'super-agent-service-'));
    const resolveModule = jest.fn();
    const service = new SuperAgentService({
      configStore: new SuperAgentConfigStore(path.join(dir, 'config.json')),
      trustedPublicKeys: {},
      resolveModule: resolveModule as never,
      dataDir: dir,
    });
    try {
      await service.initialize();
      expect(service.getSnapshot()).toMatchObject({
        managerState: 'unconfigured',
        configured: false,
        port: null,
      });
      expect(resolveModule).not.toHaveBeenCalled();
      await expect(service.ensureStarted()).resolves.toBeNull();
    } finally {
      await service.shutdown();
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });

  it('模块校验失败时进入失败态并保留未配置', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'super-agent-service-'));
    const service = new SuperAgentService({
      configStore: new SuperAgentConfigStore(path.join(dir, 'config.json')),
      trustedPublicKeys: {},
      resolveModule: jest.fn(async () => ({
        ok: false as const,
        fault: { code: 'module_selection_invalid' as const, detail: null },
      })),
      dataDir: dir,
    });
    try {
      const snapshot = await service.selectModule({ kind: 'folder', path: dir });
      expect(snapshot).toMatchObject({ managerState: 'failed', configured: false });
    } finally {
      await service.shutdown();
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });

  it('启动 Super Agent 时把常驻子进程工作目录固定到用户选择的模块目录', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'super-agent-cwd-'));
    // 用户选择的模块目录与内部数据目录必须互不混用
    const moduleDir = path.join(dir, 'user-selected-module');
    const dataDir = path.join(dir, 'internal-data');
    await fs.promises.mkdir(moduleDir, { recursive: true });
    await fs.promises.mkdir(dataDir, { recursive: true });
    // 替身子进程：保留启动流程访问的 stdout/stderr 与退出接口
    type FakeChild = EventEmitter & {
      stdout: PassThrough;
      stderr: PassThrough;
      kill: () => boolean;
    };
    const fakeChild = new EventEmitter() as unknown as FakeChild;
    fakeChild.stdout = new PassThrough();
    fakeChild.stderr = new PassThrough();
    // 替身模块监听的随机端口
    let server: net.Server | null = null;
    fakeChild.kill = jest.fn(() => {
      server?.close();
      server = null;
      queueMicrotask(() => fakeChild.emit('exit', 0, null));
      return true;
    });
    const spawnSpy = childProcess.spawn as unknown as jest.Mock;
    spawnSpy.mockImplementation((_command: string, args: string[]) => {
      // 监听启动参数里的端口，让 waitPort 能探测到就绪
      const port = Number(args[args.indexOf('--port') + 1]);
      server = net.createServer().listen(port, '127.0.0.1');
      return fakeChild as unknown as ChildProcess;
    });
    const resolveModule = jest.fn(async () => ({
      ok: true as const,
      value: {
        selection: { kind: 'folder' as const, path: moduleDir },
        moduleRoot: moduleDir,
        entrypointPath: path.join(moduleDir, 'osa-server.exe'),
        manifest: { moduleId: 'test', moduleVersion: '1.0.0', platform: 'win32', arch: 'x64' },
      },
    }));
    const service = new SuperAgentService({
      configStore: new SuperAgentConfigStore(path.join(dir, 'config.json')),
      trustedPublicKeys: {},
      resolveModule: resolveModule as never,
      dataDir,
    });
    try {
      const snapshot = await service.selectModule({ kind: 'folder', path: moduleDir });
      expect(snapshot.managerState).toBe('ready');
      expect(spawnSpy).toHaveBeenCalledTimes(1);
      expect(spawnSpy.mock.calls[0][2]).toMatchObject({ cwd: moduleDir });
    } finally {
      await service.shutdown();
      spawnSpy.mockReset();
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });
});
