/**
 * Super Agent 加载器服务测试：未配置时不启动、校验失败进入失败态。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
});
