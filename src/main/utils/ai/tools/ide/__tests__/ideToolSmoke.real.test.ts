// info IDE 真实 Bun worker 集成冒烟测试（默认跳过，YUAN_OMP_SMOKE=1 启用）
// info 前置：node scripts/bundle-ide-tool.mjs 已产出 build/ide/dist/ide-tool-worker.js
// info 运行：npx cross-env YUAN_OMP_SMOKE=1 jest src/main/utils/ai/tools/ide/__tests__/ideToolSmoke.real.test.ts
// info 覆盖：握手 / RPC P95 基准(≤15ms) / write→read 中文+反斜杠路径 / hashline edit / grep / glob / 大结果完整性 / 崩溃自动重启

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IdeToolCallInput } from '../clientTypes';
import { getIdeToolWorkerClient, resetIdeToolWorkerClientForTests } from '../IdeToolWorkerClient';
import type { IdeToolName } from '../protocol';

jest.setTimeout(180_000);

// info env 未开启时整组跳过（常规 CI 不拉起真实 Bun 进程）
const maybe = process.env.YUAN_OMP_SMOKE === '1' ? describe : describe.skip;

/** IDE 工具结果文本提取（content[].text 拼接） */
function resultText(result: unknown): string {
  const shaped = result as { content?: Array<{ text?: string }> } | null;
  return (shaped?.content ?? [])
    .map((block) => block.text ?? '')
    .join('\n');
}

/** RPC 往返耗时百分位（毫秒） */
function percentile(durations: number[], ratio: number): number {
  const sorted = [...durations].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * ratio));
  return sorted[index];
}

/** 性能断言上界（毫秒）：仅拦截「未挂死」级回归；真实 P50/P95 由用例输出供观测 */
const PERF_GATE_P95_MS = 200;

maybe('IDE worker 真实冒烟', () => {
  const client = getIdeToolWorkerClient();
  const cwd = mkdtempSync(join(tmpdir(), 'IDE-smoke-'));
  const sessionKey = `IDE-smoke-${Date.now()}`;

  /** 调用 IDE 工具（临时目录为工作区） */
  function callTool(tool: IdeToolName, params: unknown): Promise<unknown> {
    const input: IdeToolCallInput = { sessionKey, cwd, tool, params, timeoutMs: 60_000 };
    return client.call(input);
  }

  beforeAll(async () => {
    // info fail-loud：bundle 产物缺失时给出明确指引
    if (!existsSync(join(process.cwd(), 'build', 'ide', 'dist', 'ide-tool-worker.js'))) {
      throw new Error('IDE worker 产物缺失，请先执行 node scripts/bundle-ide-tool.mjs');
    }
    await client.ping();
  }, 60_000);

  afterAll(async () => {
    await client.disposeSession(sessionKey).catch(() => undefined);
    resetIdeToolWorkerClientForTests();
    rmSync(cwd, { recursive: true, force: true });
  }, 30_000);

  it('ping 往返 P95 基准（50 次采样；阈值为「未挂死」上界）', async () => {
    const durations: number[] = [];
    for (let index = 0; index < 50; index += 1) {
      const started = performance.now();
      const result = await client.ping();
      durations.push(performance.now() - started);
      expect(result.pong).toBe(true);
    }
    const p95 = percentile(durations, 0.95);
    // info 输出基准数据供验收记录（P50/P95）
    process.stdout.write(`[IDE-smoke] ping P50=${percentile(durations, 0.5).toFixed(2)}ms P95=${p95.toFixed(2)}ms\n`);
    // info 15ms 是空闲机器上的观测基准；多套实机验收并行时 CPU 争用会越界，
    // info 故此处只断言「未挂死」上界（回归表现为数量级劣化）
    expect(p95).toBeLessThanOrEqual(PERF_GATE_P95_MS);
  });

  it('write→read 往返：中文内容 + 反斜杠绝对路径', async () => {
    const content = [
      '第一行：中文内容',
      '第二行：反斜杠 C\\Users\\test 与引号 "quote"',
      '第三行：emoji 不强制 → 完毕',
    ].join('\n');
    // info 反斜杠路径：Windows 绝对路径（目录名含中文）
    const absPath = join(cwd, '中文目录', '反斜杠-文件.txt');
    await callTool('write', { path: absPath, content });
    // info 正斜杠相对路径读回（:raw 逐字校验）
    const result = await callTool('read', { path: '中文目录/反斜杠-文件.txt:raw' });
    expect(resultText(result)).toBe(content);
  });

  it('hashline edit：read 取锚 → PUT 替换生效', async () => {
    const original = '第一行 标记A\n第二行 旧内容\n第三行 标记B';
    await callTool('write', { path: 'edit-target.txt', content: original });
    // info 带行号区间读，产出 [文件#TAG] 快照头
    const readResult = resultText(await callTool('read', { path: 'edit-target.txt:1-3' }));
    const anchor = /\[([^\]#]+)#([0-9A-Fa-f]{4})\]/.exec(readResult);
    expect(anchor).not.toBeNull();
    const editInput = `[${anchor?.[1]}#${anchor?.[2]}]\nPUT 2.=2:\n+第二行 新内容`;
    await callTool('edit', { input: editInput });
    const after = resultText(await callTool('read', { path: 'edit-target.txt:raw' }));
    expect(after).toBe('第一行 标记A\n第二行 新内容\n第三行 标记B');
  });

  it('grep 命中中文 pattern', async () => {
    const result = resultText(await callTool('grep', { pattern: '标记B', path: '.' }));
    expect(result).toContain('edit-target.txt');
  });

  it('glob 列出 txt 文件', async () => {
    const result = resultText(await callTool('glob', { path: '**/*.txt' }));
    expect(result).toContain('edit-target.txt');
  });

  it('bash 执行：持久 shell 回显命令输出', async () => {
    const result = resultText(await callTool('bash', { command: 'echo IDE-bash-ok' }));
    expect(result).toContain('IDE-bash-ok');
  });

  it('ast_grep 结构化搜索：命中函数标识符（AST 内核）', async () => {
    // info 写入可解析 TS 片段，按标识符做最宽松的 AST 存在性检索
    await callTool('write', { path: 'ast-sample.ts', content: 'export function alpha() {\n  return 1;\n}\n' });
    const result = resultText(await callTool('ast_grep', { pat: 'alpha', path: 'ast-sample.ts', lang: 'typescript' }));
    expect(result).toContain('ast-sample.ts');
    expect(result.toLowerCase()).not.toContain('error');
  });

  it('大结果读取：按 IDE 原生输出预算截断且透传 truncation 元数据', async () => {
    // info IDE 上游语义：read 超出输出预算按字节截断，details.truncation 记录元数据（防模型上下文爆炸，非 RPC 丢失）
    const bigContent = `${'A'.repeat(2 * 1024 * 1024)}\nEND-MARKER`;
    writeFileSync(join(cwd, 'big.txt'), bigContent, 'utf-8');
    const result = (await callTool('read', { path: 'big.txt:raw' })) as {
      content?: Array<{ type?: string; text?: string }>;
      details?: { truncation?: { truncated?: boolean; truncatedBy?: string; totalBytes?: number; outputBytes?: number } };
    };
    const text = resultText(result);
    const truncation = result.details?.truncation;
    // info 预算随上游默认 read 行数与单行上限推导，当前为 50KB~150KB 区间；只断言确实按字节截断
    expect(text.length).toBeGreaterThanOrEqual(50 * 1024);
    expect(text.length).toBeLessThanOrEqual(153_600);
    expect(text.length).toBe(truncation?.outputBytes);
    expect(text.slice(0, 60)).toBe('A'.repeat(60));
    expect(text).not.toContain('END-MARKER');
    expect(truncation?.truncated).toBe(true);
    expect(truncation?.truncatedBy).toBe('bytes');
    expect(truncation?.totalBytes).toBe(2 * 1024 * 1024);
  });

  it('describe 分档：edit 按活跃模型动态产出变体（IDE 原生 classifyModel 机制）', async () => {
    // info 无模型/非分档模型 → full 密度 hashline 变体（与 catalog dump 同源）；deepseek 族 → 自动回落 replace
    const [defaultVariant, deepseekVariant, claudeVariant] = await Promise.all([
      client.describe('edit'),
      client.describe('edit', 'deepseek-chat'),
      client.describe('edit', 'claude-sonnet-4-5'),
    ]);
    expect(defaultVariant.description).toBe(claudeVariant.description);
    expect(deepseekVariant.description).not.toBe(defaultVariant.description);
    // info 分档同时切换参数 schema：hashline input patch 文本 vs replace old/new 文本对
    expect(JSON.stringify(deepseekVariant.parameters)).not.toBe(JSON.stringify(defaultVariant.parameters));
    process.stdout.write(
      `[IDE-smoke] edit 分档描述长度 default=${defaultVariant.description.length} deepseek(replace)=${deepseekVariant.description.length}\n`,
    );
  });

  it('describe 往返 P95 基准（30 次采样，实例缓存后；阈值为「未挂死」上界）', async () => {
    const durations: number[] = [];
    for (let index = 0; index < 30; index += 1) {
      const started = performance.now();
      const described = await client.describe('edit', 'deepseek-chat');
      durations.push(performance.now() - started);
      expect(described.description.length).toBeGreaterThan(0);
    }
    const p95 = percentile(durations, 0.95);
    process.stdout.write(
      `[IDE-smoke] describe P50=${percentile(durations, 0.5).toFixed(2)}ms P95=${p95.toFixed(2)}ms\n`,
    );
    // info 同 ping：15ms 为空闲机器观测基准，并行实机验收下放宽为未挂死上界
    expect(p95).toBeLessThanOrEqual(PERF_GATE_P95_MS);
  });

  it('能力工具 describe：外置浏览器与电脑操作产出描述与参数 schema', async () => {
    const browser = await client.describe('browser');
    const computer = await client.describe('computer');
    expect(browser.description.length).toBeGreaterThan(20);
    expect((browser.parameters as { required?: string[] }).required).toEqual(['action']);
    expect(computer.description.length).toBeGreaterThan(20);
    expect((computer.parameters as { required?: string[] }).required).toEqual(['action']);
    process.stdout.write(
      `[IDE-smoke] 能力 describe browser=${browser.description.length} computer=${computer.description.length}\n`,
    );
  });

  it('电脑操作能力探测：真实桌面后端能力与授权状态可读', async () => {
    const result = (await callTool('computer', { action: 'capabilities' })) as {
      content?: Array<{ type?: string; text?: string }>;
      details?: { backend?: string; capturePermission?: string; inputPermission?: string };
    };
    const text = resultText(result);
    process.stdout.write(`[IDE-smoke] 桌面能力 ${text.slice(0, 400)}\n`);
    expect(text.length).toBeGreaterThan(0);
    // info 桌面后端为原生 Windows 实现，截屏与输入能力均可用
    expect(result.details?.backend).toBe('win32');
    expect(result.details?.capturePermission).toBe('granted');
    expect(result.details?.inputPermission).toBe('granted');
  });

  it('外置浏览器能力：列举标签页（不拉起浏览器实例）', async () => {
    const result = (await callTool('browser', { action: 'tabs' })) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = resultText(result);
    process.stdout.write(`[IDE-smoke] 浏览器标签 ${text.slice(0, 200)}\n`);
    expect(text.length).toBeGreaterThan(0);
  });

  it('中止语义：abort 后调用以 CANCELLED 上抛（不转模型可见 isError 结果）', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      client.call({ sessionKey, cwd, tool: 'read', params: { path: 'edit-target.txt' }, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('崩溃自愈：shutdown 后下次调用自动重启', async () => {
    client.shutdown();
    const result = await client.ping();
    expect(result.pong).toBe(true);
  });
});
