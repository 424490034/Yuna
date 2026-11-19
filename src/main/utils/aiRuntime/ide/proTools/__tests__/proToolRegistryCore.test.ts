/**
 * 专业工具注册表核心测试：默认关闭、显式启停、真实文件系统探测。
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createProToolRegistry,
  PRO_TOOL_IDS,
  type ProToolRegistryOptions,
} from '../proToolRegistryCore';

/** 临时目录 */
let root = '';

/** 临时文件路径 */
let executable = '';

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'pro-tool-registry-'));
  executable = path.join(root, 'fake-tool');
  writeFileSync(executable, '');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 创建注册表（可覆盖环境） */
function createRegistry(options?: ProToolRegistryOptions) {
  return createProToolRegistry(options);
}

describe('proToolRegistryCore 默认策略', () => {
  it('所有专业工具默认关闭且不可用', () => {
    const registry = createRegistry({ env: {} });
    const statuses = registry.listStatuses();
    expect(statuses.map((status) => status.id)).toEqual([...PRO_TOOL_IDS]);
    for (const status of statuses) {
      expect(status.enabled).toBe(false);
      expect(status.available).toBe(false);
      expect(status.unavailableReason).toContain('默认关闭');
      expect(status.installHint.length).toBeGreaterThan(0);
    }
  });

  it('显式启用不会静默安装或自动定位可执行文件', () => {
    const registry = createRegistry({ env: {} });
    const status = registry.enable('ida');
    expect(status.enabled).toBe(true);
    expect(status.available).toBe(false);
    expect(status.unavailableReason).toContain('未配置');
    expect(registry.disable('ida').enabled).toBe(false);
  });
});

describe('proToolRegistryCore 可执行文件探测', () => {
  it('识别配置中存在的绝对路径', () => {
    const registry = createRegistry({
      env: {},
      config: { ida: { enabled: true, executablePath: executable } },
    });
    const status = registry.getStatus('ida');
    expect(status.available).toBe(true);
    expect(status.executablePath).toBe(executable);
    expect(status.unavailableReason).toBeNull();
    expect(registry.canInvoke('ida')).toBe(true);
  });

  it('环境变量路径只用于定位，不会自动启用工具', () => {
    const registry = createRegistry({
      env: { YUNA_PRO_TOOL_MARKIT_PATH: executable },
    });
    const disabled = registry.getStatus('markit');
    expect(disabled.enabled).toBe(false);
    expect(disabled.available).toBe(true);
    expect(disabled.unavailableReason).toContain('默认关闭');

    const enabled = registry.enable('markit');
    expect(enabled.available).toBe(true);
    expect(enabled.executablePath).toBe(executable);
    expect(enabled.unavailableReason).toBeNull();
  });

  it('配置路径不存在时给出不可用原因', () => {
    const missing = path.join(root, 'missing-tool');
    const registry = createRegistry({
      env: {},
      config: { stencil: { enabled: true, executablePath: missing } },
    });
    const status = registry.getStatus('stencil');
    expect(status.available).toBe(false);
    expect(status.unavailableReason).toContain('不存在');
  });

  it('在 PATH 中解析配置的命令名', () => {
    const command = 'fake-ida-command';
    writeFileSync(path.join(root, command), '');
    const registry = createRegistry({
      env: { PATH: root },
      config: { ida: { enabled: true, executablePath: command } },
    });
    const status = registry.getStatus('ida');
    expect(status.available).toBe(true);
    expect(status.executablePath).toBe(path.join(root, command));
  });

  it('支持运行时更新可执行文件并重新探测', () => {
    const registry = createRegistry({
      env: {},
      config: { sharpshooter: { enabled: true } },
    });
    expect(registry.getStatus('sharpshooter').available).toBe(false);
    registry.setExecutable('sharpshooter', executable);
    expect(registry.getStatus('sharpshooter').available).toBe(true);
  });

  it('探测只使用真实文件系统', () => {
    expect(existsSync(executable)).toBe(true);
    const registry = createRegistry({
      env: {},
      config: { markit: { enabled: true, executablePath: executable } },
    });
    expect(registry.getStatus('markit').available).toBe(true);
  });
});
