import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createPythonKernel } from '../pythonRunnerCore';
import type { PythonKernel } from '../pythonRunnerCore';
import type { EvalCellOutput, EvalCellResult } from '../evalTypes';

// 断言单元格成功并返回输出
function requireOutput(result: EvalCellResult): EvalCellOutput {
  expect(result.status).toBe('ok');
  if (!result.output) {
    throw new Error(`cell ${result.cellId} 缺少输出`);
  }
  return result.output;
}

// 断言单元格成功并返回文本
function requireText(result: EvalCellResult): string {
  return requireOutput(result).text;
}

// 计算文本的 UTF-8 字节数
function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

describe('pythonRunnerCore', () => {
  jest.setTimeout(20000);

  // 每个用例结束后释放子进程
  let kernel: PythonKernel | null = null;

  afterEach(() => {
    kernel?.dispose();
    kernel = null;
  });

  it('在多个单元格之间保持 Python 命名空间', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 3000 });

    expect(requireText(await kernel.runCell({ code: 'x = 1' }))).toBe('');
    expect(requireText(await kernel.runCell({ code: 'x + 1' }))).toBe('2');
    expect(requireText(await kernel.runCell({ code: 'print(x + 10)' }))).toBe('11');
  });

  it('返回顶层异常的 traceback、name 与 message', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 3000 });

    const result = await kernel.runCell({ code: 'raise ValueError("boom")' });

    expect(result.status).toBe('error');
    expect(result.error?.name).toBe('ValueError');
    expect(result.error?.message).toBe('boom');
    expect(result.error?.text).toContain('Traceback');
    expect(result.error?.text).toContain('ValueError');
  });

  it('按单元格超时终止进程并允许后续单元格重建', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 120 });
    const startedAt = Date.now();

    const result = await kernel.runCell({ code: 'import time\ntime.sleep(5)' });

    expect(result.status).toBe('timeout');
    expect(result.stopReason).toBe('cell-timeout');
    expect(Date.now() - startedAt).toBeLessThan(3000);

    const next = await kernel.runCell({ code: '1 + 1' });
    expect(requireText(next)).toBe('2');
  });

  it('超出会话总预算时按 total-budget 返回超时', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 5000, totalBudgetMs: 120 });

    const result = await kernel.runCell({ code: 'import time\ntime.sleep(5)' });

    expect(result.status).toBe('timeout');
    expect(result.stopReason).toBe('total-budget');
  });

  it('通过 env 选项向子进程注入环境变量', async () => {
    kernel = await createPythonKernel({
      perCellTimeoutMs: 3000,
      env: { PY_EVAL_MARKER: 'yes' },
    });

    const result = await kernel.runCell({
      code: 'import os\nos.environ.get("PY_EVAL_MARKER", "")',
    });

    expect(requireText(result)).toBe('yes');
  });

  it('取消信号中止阻塞单元格并返回 cancelled', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 5000 });
    const controller = new AbortController();

    const pending = kernel.runCell({
      code: 'import time\ntime.sleep(5)',
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 60);
    const result = await pending;

    expect(result.status).toBe('cancelled');
    expect(result.stopReason).toBe('cancelled');

    const next = await kernel.runCell({ code: '3 + 4' });
    expect(requireText(next)).toBe('7');
  });

  it('对超长输出执行字节与行数截断', async () => {
    kernel = await createPythonKernel({
      perCellTimeoutMs: 3000,
      outputLimits: { maxLines: 5, maxBytes: 200 },
    });

    const result = await kernel.runCell({ code: 'print("x" * 5000)' });

    const output = requireOutput(result);
    expect(output.truncated).toBe(true);
    expect(output.text).toContain('truncated');
    expect(utf8Bytes(output.text)).toBeLessThanOrEqual(200);
  });

  it('进程非零退出时返回错误且后续单元格可重建', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 3000 });

    const result = await kernel.runCell({ code: 'import os\nos._exit(3)' });

    expect(result.status).toBe('error');
    expect(result.error?.text.length ?? 0).toBeGreaterThan(0);

    const next = await kernel.runCell({ code: '2 + 3' });
    expect(requireText(next)).toBe('5');
  });

  it('使用 cwd 选项决定子进程工作目录', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'python-eval-'));
    try {
      kernel = await createPythonKernel({ cwd: directory, perCellTimeoutMs: 3000 });

      const result = await kernel.runCell({ code: 'import os\nos.getcwd()' });

      expect(requireText(result).toLowerCase()).toBe(directory.toLowerCase());
    } finally {
      kernel?.dispose();
      kernel = null;
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
      rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('释放后不再存活且拒绝新单元格', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 3000 });
    expect(kernel.isAlive()).toBe(true);

    kernel.dispose();
    expect(kernel.isAlive()).toBe(false);
    kernel = null;

    const disposed = createPythonKernel({ perCellTimeoutMs: 3000 });
    const created = await disposed;
    created.dispose();
    await expect(created.runCell({ code: '1 + 1' })).rejects.toThrow('已释放');
  });
});
