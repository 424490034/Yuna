/**
 * @jest-environment node
 */
// info pluginToggle 单元测试：市场条目走注册表 / 本地条目走直接开关（蓝本 toggle.ts 分流语义）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readPluginRuntimeConfig, writePluginRuntimeConfig } from '../pluginRegistry';
import { setInstalledPluginEnabled } from '../pluginToggle';

// info 临时目录
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-toggle-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('P11 启停分流', () => {
  test('市场插件名命中 marketplaceIds 时走注册表分流', async () => {
    const lockPath = path.join(tmpRoot, 'omp-plugins.lock.json');
    await writePluginRuntimeConfig(lockPath, {
      plugins: { 'mkt-plugin': { version: '1.0.0', enabledFeatures: null, enabled: true } },
      settings: {},
    });
    let npmCalls = 0;
    let mktCalls = 0;
    await setInstalledPluginEnabled('mkt-plugin', {
      enabled: false,
      marketplaceIds: new Set(['mkt-plugin']),
      onMarketplace: async () => {
        mktCalls += 1;
        // info 市场分流动作：lockfile 状态写入（真实实现由 pluginRegistry 承接）
        const config = await readPluginRuntimeConfig(tmpRoot);
        config.plugins['mkt-plugin'].enabled = false;
        await writePluginRuntimeConfig(lockPath, config);
      },
      onNpm: async () => {
        npmCalls += 1;
      },
    });
    expect(mktCalls).toBe(1);
    expect(npmCalls).toBe(0);
    const lock = await readPluginRuntimeConfig(tmpRoot);
    expect(lock.plugins['mkt-plugin'].enabled).toBe(false);
  });

  test('非市场插件名走 npm 直接开关', async () => {
    let npmCalls = 0;
    let mktCalls = 0;
    await setInstalledPluginEnabled('local-plugin', {
      enabled: false,
      marketplaceIds: new Set(['mkt-plugin']),
      onMarketplace: async () => {
        mktCalls += 1;
      },
      onNpm: async () => {
        npmCalls += 1;
        // info npm 分流动作：lockfile 直接写 enabled（本地条目无注册表层）
        const lockPath = path.join(tmpRoot, 'omp-plugins.lock.json');
        const config = await readPluginRuntimeConfig(tmpRoot);
        config.plugins['local-plugin'] = { version: '1.0.0', enabledFeatures: null, enabled: false };
        await writePluginRuntimeConfig(lockPath, config);
      },
    });
    expect(npmCalls).toBe(1);
    expect(mktCalls).toBe(0);
    const lock = await readPluginRuntimeConfig(tmpRoot);
    expect(lock.plugins['local-plugin'].enabled).toBe(false);
  });

  test('启用恢复写回 true', async () => {
    const lockPath = path.join(tmpRoot, 'omp-plugins.lock.json');
    await writePluginRuntimeConfig(lockPath, {
      plugins: { 'mkt-plugin': { version: '1.0.0', enabledFeatures: null, enabled: false } },
      settings: {},
    });
    await setInstalledPluginEnabled('mkt-plugin', {
      enabled: true,
      marketplaceIds: new Set(['mkt-plugin']),
      onMarketplace: async () => {
        const config = await readPluginRuntimeConfig(tmpRoot);
        config.plugins['mkt-plugin'].enabled = true;
        await writePluginRuntimeConfig(lockPath, config);
      },
      onNpm: async () => {
        throw new Error('不应走 npm 分流');
      },
    });
    const lock = await readPluginRuntimeConfig(tmpRoot);
    expect(lock.plugins['mkt-plugin'].enabled).toBe(true);
  });
});
