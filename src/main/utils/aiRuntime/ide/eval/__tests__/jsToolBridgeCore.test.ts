import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createEvalToolBridge } from '../evalToolBridgeCore';
import type { EvalApprovalRequest, EvalToolBridge } from '../evalToolBridgeTypes';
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

describe('jsToolBridgeCore', () => {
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

  it('单元格可 await read 读取真实文件', async () => {
    bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const result = await kernel.runCell({ code: "await read('note.txt')" });

    expect(requireOutput(result).text).toBe('hello-bridge');
  });

  it('tool 返回对象与字符串并保持 JSON 安全', async () => {
    bridge = createEvalToolBridge({
      registry: {
        echo: {
          operation: 'read',
          run: ({ args }) => ({ received: args.value, count: 3, ok: true }),
        },
        text: { operation: 'read', run: () => 'plain-text' },
      },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['echo', 'text'],
        rootDir: root,
      }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const objectResult = await kernel.runCell({
      code: "await tool('echo', { value: { a: 1, b: 'x' } })",
    });
    const objectOutput = requireOutput(objectResult);
    expect(objectOutput.kind).toBe('object');
    expect(objectOutput.text).toContain('received');
    expect(objectOutput.text).toContain('"b":"x"');

    const textResult = await kernel.runCell({ code: "await tool('text', {})" });
    expect(requireOutput(textResult).text).toBe('plain-text');
  });

  it('策略拒绝时 Promise 拒绝并可捕获错误代码', async () => {
    bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ rootDir: root }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const result = await kernel.runCell({
      code: "let code; try { await tool('read', { path: 'note.txt' }) } catch (error) { code = error.code } code",
    });

    expect(requireOutput(result).text).toBe('disabled');
  });

  it('需要审批但无审批回调时 Promise 以审批错误拒绝', async () => {
    bridge = createEvalToolBridge({
      registry: {
        edit: {
          operation: 'write',
          run: ({ path, args }) => {
            writeFileSync(join(root, String(path)), String(args.content ?? ''), 'utf8');
            return 'written';
          },
        },
      },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['edit'],
        rootDir: root,
        requireApproval: true,
      }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const result = await kernel.runCell({
      code: "let code; try { await tool('edit', { path: 'note.txt', content: 'x' }) } catch (error) { code = error.code } code",
    });

    expect(requireOutput(result).text).toBe('approval-required');
    expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('hello-bridge');
  });

  it('审批通过后执行异步处理器并返回对象结果', async () => {
    const approvals: EvalApprovalRequest[] = [];
    bridge = createEvalToolBridge({
      registry: {
        edit: {
          operation: 'write',
          run: async ({ path, args }) => {
            await new Promise<void>((resolve) => setTimeout(resolve, 15));
            const content = String(args.content ?? '');
            writeFileSync(join(root, String(path)), content, 'utf8');
            return { written: true, bytes: Buffer.byteLength(content, 'utf8') };
          },
        },
      },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['edit'],
        rootDir: root,
        requireApproval: true,
      }),
      approval: (request) => {
        approvals.push(request);
        return true;
      },
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 3000, toolBridge: bridge });

    const result = await kernel.runCell({
      code: "await tool('edit', { path: 'async.txt', content: 'hello' })",
    });

    const output = requireOutput(result);
    expect(output.kind).toBe('object');
    expect(output.text).toContain('"written":true');
    expect(readFileSync(join(root, 'async.txt'), 'utf8')).toBe('hello');
    expect(approvals).toHaveLength(1);
    expect(approvals[0].tool).toBe('edit');
  });
});
