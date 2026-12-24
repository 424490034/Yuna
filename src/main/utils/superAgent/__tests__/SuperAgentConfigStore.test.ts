/**
 * Super Agent 模块配置存储测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SuperAgentConfigStore } from '../SuperAgentConfigStore';

describe('SuperAgentConfigStore', () => {
  it('保存并读取模块选择，清除后回到未配置', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'super-agent-config-'));
    try {
      const store = new SuperAgentConfigStore(path.join(dir, 'config.json'));
      await expect(store.load()).resolves.toMatchObject({
        config: { activeModule: null },
      });
      await store.saveActiveModule({ kind: 'folder', path: path.join(dir, 'module') });
      await expect(store.load()).resolves.toMatchObject({
        config: {
          activeModule: {
            selection: { kind: 'folder', path: path.join(dir, 'module') },
          },
        },
      });
      await store.clearActiveModule();
      await expect(store.load()).resolves.toMatchObject({
        config: { activeModule: null },
      });
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });
});
