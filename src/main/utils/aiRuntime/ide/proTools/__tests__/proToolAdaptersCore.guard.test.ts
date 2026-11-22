/**
 * 专业工具适配器守卫测试：禁用、缺失、策略拒绝与环境/参数注入拒绝。
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createProToolAdapter,
  type ProToolAdapterId,
  type ProToolAdapterOptions,
} from '../proToolAdaptersCore';
import { createProToolRegistry } from '../proToolRegistryCore';
import { ProToolRunner } from '../proToolRunnerCore';

/** 临时目录 */
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'pro-tool-adapter-guard-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入临时脚本并返回路径 */
function writeScript(name: string, source: string): string {
  const script = path.join(root, name);
  writeFileSync(script, source, 'utf8');
  return script;
}

/** 写入会留下执行标记的脚本 */
function writeMarkerScript(marker: string): string {
  return writeScript(
    'marker.cjs',
    `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'spawned');`,
  );
}

/** 构造适配器（可指定启用与可执行文件） */
function createAdapter(
  tool: ProToolAdapterId,
  options?: {
    enabled?: boolean;
    executablePath?: string;
    policy?: ProToolAdapterOptions['policy'];
    env?: ProToolAdapterOptions['env'];
  },
): ReturnType<typeof createProToolAdapter> {
  const registry = createProToolRegistry({ env: {} });
  if (options?.enabled !== false) {
    registry.enable(tool);
  }
  registry.setExecutable(tool, options?.executablePath ?? process.execPath);
  return createProToolAdapter(tool, {
    registry,
    runner: new ProToolRunner({ maxConcurrent: 2 }),
    policy: options?.policy,
    env: options?.env,
  });
}

describe('proToolAdaptersCore 可用性守卫', () => {
  it('禁用工具不会启动进程', async () => {
    const marker = path.join(root, 'disabled.txt');
    const script = writeMarkerScript(marker);
    const result = await createAdapter('ida', { enabled: false }).run({ args: [script] });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('disabled');
    expect(result.command).toBeNull();
    expect(result.reason).toContain('默认关闭');
    expect(existsSync(marker)).toBe(false);
  });

  it('可执行文件缺失时返回不可用原因', async () => {
    const missing = path.join(root, 'missing-tool');
    const result = await createAdapter('markit', { executablePath: missing }).run({});
    expect(result.ok).toBe(false);
    expect(result.code).toBe('unavailable');
    expect(result.command).toBeNull();
    expect(result.reason).toContain('不存在');
  });

  it('策略拒绝时不会启动进程', async () => {
    const marker = path.join(root, 'policy.txt');
    const script = writeMarkerScript(marker);
    const result = await createAdapter('ida', {
      policy: { enabled: true, allowedTools: ['markit'] },
    }).run({ args: [script] });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('policy_denied');
    expect(result.reason).toContain('不在允许列表');
    expect(existsSync(marker)).toBe(false);
  });

  it('策略未启用时即使注册表启用也拒绝', async () => {
    const result = await createAdapter('stencil', { policy: { enabled: false } }).run({});
    expect(result.ok).toBe(false);
    expect(result.code).toBe('policy_denied');
    expect(result.reason).toContain('默认关闭');
  });
});

describe('proToolAdaptersCore 输入净化', () => {
  it.each(['value; rm -rf /', '$(whoami)', 'bad\0arg', 'line\nbreak'])(
    '拒绝危险参数：%j',
    async (dangerous) => {
      const marker = path.join(root, 'inject.txt');
      const script = writeMarkerScript(marker);
      const result = await createAdapter('stencil').run({ args: [script, dangerous] });
      expect(result.ok).toBe(false);
      expect(result.code).toBe('invalid_request');
      expect(result.reason).toContain('参数');
      expect(existsSync(marker)).toBe(false);
    },
  );

  it('拒绝危险工作目录', async () => {
    const result = await createAdapter('markit').run({ cwd: `${root}; rm -rf /` });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('invalid_request');
    expect(result.reason).toContain('工作目录');
  });

  it('拒绝危险环境变量键与值', async () => {
    const badKey = await createAdapter('markit').run({ env: { 'BAD-KEY': '1' } });
    expect(badKey.code).toBe('invalid_request');
    expect(badKey.reason).toContain('环境变量');

    const badValue = await createAdapter('markit').run({ env: { NODE_OPTIONS: '--inspect' } });
    expect(badValue.code).toBe('invalid_request');
    expect(badValue.reason).toContain('NODE_OPTIONS');
  });
});
