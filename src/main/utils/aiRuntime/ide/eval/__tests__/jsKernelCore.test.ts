import { createJsKernel } from '../jsKernelCore';
import type { JsKernel } from '../jsKernelCore';
import type { EvalCellOutput, EvalCellResult } from '../evalTypes';

// 断言结果成功并返回输出，避免测试中散落非空断言
function requireOutput(result: EvalCellResult): EvalCellOutput {
  expect(result.status).toBe('ok');
  if (!result.output) {
    throw new Error(`cell ${result.cellId} 缺少输出`);
  }
  return result.output;
}

// 计算文本的 UTF-8 字节数
function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

describe('jsKernelCore', () => {
  let kernel: JsKernel | null = null;

  afterEach(() => {
    kernel?.dispose();
    kernel = null;
  });

  it('在多个单元格之间共享 JS 全局状态', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 1000 });

    const first = await kernel.runCell({ code: 'var base = 40; base' });
    expect(requireOutput(first).text).toBe('40');

    const second = await kernel.runCell({ code: 'base + 2' });
    expect(requireOutput(second).text).toBe('42');

    const third = await kernel.runCell({ code: 'globalThis.shared = { value: 7 }; shared.value' });
    expect(requireOutput(third).text).toBe('7');

    const fourth = await kernel.runCell({ code: 'shared.value * 2' });
    expect(requireOutput(fourth).text).toBe('14');
  });

  it('支持顶层 await', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 1000 });

    const result = await kernel.runCell({
      code: 'var awaited = await Promise.resolve(41); awaited + 1',
    });

    expect(result.status).toBe('ok');
    expect(requireOutput(result).text).toBe('42');
  });

  it('抛出异常时返回可读的 name、message 与 stack', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 1000 });

    const result = await kernel.runCell({ code: 'throw new RangeError("bad range")' });

    expect(result.status).toBe('error');
    expect(result.error?.name).toBe('RangeError');
    expect(result.error?.message).toBe('bad range');
    expect(result.error?.stack).toContain('RangeError');
    expect(result.error?.text).toContain('bad range');
  });

  it('语法错误也能返回可读信息', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 1000 });

    const result = await kernel.runCell({ code: 'const = 1' });

    expect(result.status).toBe('error');
    expect(result.error?.name).toBe('SyntaxError');
  });

  it('沙箱内不暴露文件系统、网络与宿主进程 API', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 1000 });

    const result = await kernel.runCell({
      code: '[typeof require, typeof fetch, typeof process, typeof globalThis.Buffer].join(",")',
    });

    expect(requireOutput(result).text).toBe('undefined,undefined,undefined,undefined');
  });

  it('对长文本执行字节与行数截断', async () => {
    kernel = await createJsKernel({
      perCellTimeoutMs: 1000,
      outputLimits: { maxLines: 3, maxBytes: 200 },
    });

    const result = await kernel.runCell({
      code: 'Array.from({ length: 80 }, (_, index) => "line-" + index).join("\\n")',
    });

    const output = requireOutput(result);
    expect(output.truncated).toBe(true);
    expect(output.text).toContain('truncated');
    expect(utf8Bytes(output.text)).toBeLessThanOrEqual(200);
  });

  it('对循环引用与大对象输出进行有界格式化', async () => {
    kernel = await createJsKernel({
      perCellTimeoutMs: 1000,
      outputLimits: { maxArrayItems: 3, maxBytes: 512 },
    });

    const result = await kernel.runCell({
      code: 'const cyclic = {}; cyclic.self = cyclic; cyclic.list = Array.from({ length: 50 }, (_, index) => index); cyclic',
    });

    const output = requireOutput(result);
    expect(output.kind).toBe('object');
    expect(output.text).toContain('[Circular]');
    expect(output.truncated).toBe(true);
    expect(output.text).toContain('items omitted');
  });

  it('同步死循环按单元格超时中断并可继续执行后续单元格', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 60 });

    const startedAt = Date.now();
    const result = await kernel.runCell({ code: 'while (true) {}' });
    const elapsed = Date.now() - startedAt;

    expect(result.status).toBe('timeout');
    expect(result.stopReason).toBe('cell-timeout');
    expect(elapsed).toBeLessThan(3000);

    const next = await kernel.runCell({ code: '1 + 1' });
    expect(requireOutput(next).text).toBe('2');
  });

  it('等待永不落定的 Promise 时按超时返回', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 60 });

    const result = await kernel.runCell({ code: 'await new Promise(() => {})' });

    expect(result.status).toBe('timeout');
    expect(result.stopReason).toBe('cell-timeout');
  });

  it('取消信号可中止等待中的单元格', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 5000 });
    const controller = new AbortController();

    const pending = kernel.runCell({
      code: 'await new Promise(() => {})',
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 40);
    const result = await pending;

    expect(result.status).toBe('cancelled');
    expect(result.stopReason).toBe('cancelled');
  });

  it('已取消的单元格立即返回取消结果', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 5000 });
    const controller = new AbortController();
    controller.abort();

    const result = await kernel.runCell({ code: '1 + 1', signal: controller.signal });

    expect(result.status).toBe('cancelled');
    expect(result.stopReason).toBe('cancelled');
  });

  it('超出会话总预算时按 total-budget 返回超时', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 5000, totalBudgetMs: 80 });

    const result = await kernel.runCell({ code: 'while (true) {}' });

    expect(result.status).toBe('timeout');
    expect(result.stopReason).toBe('total-budget');
  });

  it('超时与取消路径不创建定时器，不残留计时器资源', async () => {
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
    const setIntervalSpy = jest.spyOn(global, 'setInterval');

    try {
      kernel = await createJsKernel({ perCellTimeoutMs: 50 });
      const blocked = await kernel.runCell({ code: 'while (true) {}' });
      expect(blocked.status).toBe('timeout');

      const awaiting = await kernel.runCell({ code: 'await new Promise(() => {})' });
      expect(awaiting.status).toBe('timeout');

      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(setIntervalSpy).not.toHaveBeenCalled();
    } finally {
      setTimeoutSpy.mockRestore();
      setIntervalSpy.mockRestore();
    }
  });
});
