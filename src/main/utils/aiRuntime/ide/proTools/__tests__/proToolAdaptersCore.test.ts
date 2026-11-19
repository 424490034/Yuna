/**
 * 专业工具适配器运行测试：真实启动、参数传递、环境归一化、失败、超时与输出上限。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PRO_TOOL_ADAPTER_IDS,
  createProToolAdapter,
  createProToolAdapters,
  type ProToolAdapterId,
  type ProToolAdapterOptions,
} from '../proToolAdaptersCore';
import { createProToolRegistry } from '../proToolRegistryCore';
import { ProToolRunner } from '../proToolRunnerCore';

/** 临时目录 */
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'pro-tool-adapter-'));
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

/** 构造已启用工具的注册表 */
function createRegistry(tool: ProToolAdapterId, executablePath: string): ReturnType<typeof createProToolRegistry> {
  const registry = createProToolRegistry({ env: {} });
  registry.enable(tool);
  registry.setExecutable(tool, executablePath);
  return registry;
}

/** 创建适配器与运行器 */
function createFixture(
  tool: ProToolAdapterId,
  options?: Omit<ProToolAdapterOptions, 'registry'> & { executablePath?: string },
): { adapter: ReturnType<typeof createProToolAdapter>; runner: ProToolRunner } {
  const runner = new ProToolRunner({ maxConcurrent: 2 });
  const registry = createRegistry(tool, options?.executablePath ?? process.execPath);
  const adapterOptions: ProToolAdapterOptions = {
    registry,
    runner,
    policy: options?.policy,
    env: options?.env,
  };
  return { adapter: createProToolAdapter(tool, adapterOptions), runner };
}

describe('proToolAdaptersCore 真实执行', () => {
  it.each(PRO_TOOL_ADAPTER_IDS)('%s 适配器启动真实进程并传递参数', async (tool) => {
    const script = writeScript(
      'echo.cjs',
      [
        'process.stdout.write(JSON.stringify({',
        '  args: process.argv.slice(2),',
        '  cwd: process.cwd(),',
        '  env: process.env.YUNA_PRO_TOOL_TEST ?? null,',
        '}));',
      ].join('\n'),
    );
    const { adapter, runner } = createFixture(tool, { env: { YUNA_PRO_TOOL_TEST: 'base' } });
    const result = await adapter.run({
      args: [script, '--flag', 'value with space'],
      cwd: root,
      env: { YUNA_PRO_TOOL_TEST: 'override' },
    });
    expect(result.ok).toBe(true);
    expect(result.code).toBe('ok');
    expect(result.command).toBe(process.execPath);
    expect(result.args[0]).toBe(script);
    expect(result.cwd).toBe(path.resolve(root));
    const payload = JSON.parse(result.stdout) as {
      args: string[];
      cwd: string;
      env: string | null;
    };
    expect(payload.args).toEqual(['--flag', 'value with space']);
    expect(payload.cwd).toBe(path.resolve(root));
    expect(payload.env).toBe('override');
    expect(result.outputBytes).toBeGreaterThan(0);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(runner.activeCount).toBe(0);
  });

  it('失败时映射标准输出、标准错误与退出码', async () => {
    const script = writeScript(
      'fail.cjs',
      "process.stdout.write('out');process.stderr.write('err');process.exit(4);",
    );
    const { adapter } = createFixture('markit');
    const result = await adapter.run({ args: [script] });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('failed');
    expect(result.exitCode).toBe(4);
    expect(result.stdout).toBe('out');
    expect(result.stderr).toBe('err');
    expect(result.error).toContain('4');
  });

  it('超时后终止进程并返回超时结果', async () => {
    const script = writeScript('timeout.cjs', 'setInterval(() => {}, 1000);');
    const { adapter, runner } = createFixture('ida');
    const started = Date.now();
    const result = await adapter.run({ args: [script], timeoutMs: 100 });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('timeout');
    expect(result.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(runner.activeCount).toBe(0);
  });

  it('输出超过上限时停止并标记', async () => {
    const script = writeScript(
      'output.cjs',
      "process.stdout.write(Buffer.alloc(262144, 0x41));setInterval(() => {}, 1000);",
    );
    const { adapter } = createFixture('stencil');
    const result = await adapter.run({ args: [script], maxOutputBytes: 128, timeoutMs: 5000 });
    expect(result.code).toBe('output_limit');
    expect(result.outputLimitExceeded).toBe(true);
    expect(Buffer.byteLength(result.stdout, 'utf8') + Buffer.byteLength(result.stderr, 'utf8')).toBeLessThanOrEqual(
      128,
    );
  });
});

describe('proToolAdaptersCore 集合接口', () => {
  it('暴露三种工具与统一运行入口', () => {
    const adapters = createProToolAdapters({ registry: createProToolRegistry({ env: {} }) });
    expect(adapters.ida.tool).toBe('ida');
    expect(adapters.markit.tool).toBe('markit');
    expect(adapters.stencil.tool).toBe('stencil');
    expect(typeof adapters.run).toBe('function');
  });
});
