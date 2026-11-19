import { createEvalToolBridge } from '../evalToolBridgeCore';
import type { EvalToolBridge } from '../evalToolBridgeTypes';
import { createEvalToolPolicy } from '../evalToolPolicyCore';
import { createJsKernel } from '../jsKernelCore';
import type { JsKernel } from '../jsKernelCore';
import type { EvalCellOutput, EvalCellResult } from '../evalTypes';
import {
  createEvalToolBridgeWorkspace,
  createReadHandler,
} from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';

// 断言结果成功并返回输出
function requireOutput(result: EvalCellResult): EvalCellOutput {
  expect(result.status).toBe('ok');
  if (!result.output) {
    throw new Error(`cell ${result.cellId} 缺少输出`);
  }
  return result.output;
}

describe('jsToolBridgeRuntime', () => {
  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 目录路径
  let root = '';
  // 当前内核
  let kernel: JsKernel | null = null;
  // 当前工具桥
  let bridge: EvalToolBridge | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
    root = workspace.root;
  });

  // 每个用例后释放内核、工具桥并清理目录
  afterEach(() => {
    kernel?.dispose();
    kernel = null;
    bridge?.dispose();
    bridge = null;
    workspace.cleanup();
  });

  it('桥超时拒绝 Promise 而不是挂起单元格', async () => {
    bridge = createEvalToolBridge({
      registry: { slow: { operation: 'read', run: () => new Promise<never>(() => {}) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['slow'], rootDir: root }),
      defaultTimeoutMs: 30,
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 5000, toolBridge: bridge });
    const startedAt = Date.now();

    const result = await kernel.runCell({
      code: "let code; try { await tool('slow', {}) } catch (error) { code = error.code } code",
    });

    expect(requireOutput(result).text).toBe('timeout');
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });

  it('单元格取消时中断桥调用并可继续执行后续单元格', async () => {
    let sawAbort = false;
    bridge = createEvalToolBridge({
      registry: {
        slow: {
          operation: 'read',
          run: ({ signal }) =>
            new Promise<never>((_resolve, reject) => {
              signal.addEventListener(
                'abort',
                () => {
                  sawAbort = true;
                  reject(new Error('aborted'));
                },
                { once: true },
              );
            }),
        },
      },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['slow'], rootDir: root }),
      defaultTimeoutMs: 5000,
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 5000, toolBridge: bridge });
    const controller = new AbortController();

    const pending = kernel.runCell({ code: "await tool('slow', {})", signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    const result = await pending;

    expect(result.status).toBe('cancelled');
    expect(sawAbort).toBe(true);

    const next = await kernel.runCell({ code: '1 + 1' });
    expect(requireOutput(next).text).toBe('2');
  });

  it('多个单元格共享变量并持续使用工具', async () => {
    bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const first = await kernel.runCell({ code: "var total = (await read('note.txt')).length; total" });
    expect(requireOutput(first).text).toBe('12');

    const second = await kernel.runCell({
      code: "total = total + (await read('note.txt')).length; total",
    });
    expect(requireOutput(second).text).toBe('24');
  });

  it('不暴露宿主句柄与逃逸 API', async () => {
    bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const globals = await kernel.runCell({
      code: "[typeof require, typeof process, typeof fetch, typeof Buffer, typeof globalThis.__host].join(',')",
    });
    expect(requireOutput(globals).text).toBe('undefined,undefined,undefined,undefined,undefined');

    const escape = await kernel.runCell({
      code: "(() => { try { Function('return process')(); return 'escaped' } catch (error) { return 'blocked' } })()",
    });
    expect(requireOutput(escape).text).toBe('blocked');
  });
});
