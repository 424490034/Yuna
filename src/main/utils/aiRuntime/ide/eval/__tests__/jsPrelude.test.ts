import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createEvalToolBridge } from '../evalToolBridgeCore';
import type { EvalToolBridge, EvalToolHandler } from '../evalToolBridgeTypes';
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

describe('jsPrelude', () => {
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

  it('安装 tool 与 read/write/bash 薄封装', async () => {
    bridge = createEvalToolBridge({
      registry: {
        read: { operation: 'read', run: createReadHandler(root) },
        write: {
          operation: 'write',
          run: ({ path, args }) => {
            writeFileSync(join(root, String(path)), String(args.content ?? ''), 'utf8');
            return 'written';
          },
        },
        bash: { operation: 'execute', run: ({ command }) => `ran:${command}` },
      },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['read', 'write', 'bash'],
        rootDir: root,
        allowCommands: true,
      }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const result = await kernel.runCell({
      code: "[typeof tool, typeof read, typeof write, typeof bash].join(',')",
    });

    expect(requireOutput(result).text).toBe('function,function,function,function');
  });

  it('read/write 封装通过工具桥访问真实文件', async () => {
    bridge = createEvalToolBridge({
      registry: {
        read: { operation: 'read', run: createReadHandler(root) },
        write: {
          operation: 'write',
          run: ({ path, args }) => {
            writeFileSync(join(root, String(path)), String(args.content ?? ''), 'utf8');
            return 'written';
          },
        },
      },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['read', 'write'],
        rootDir: root,
      }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const readResult = await kernel.runCell({ code: "await read('note.txt')" });
    expect(requireOutput(readResult).text).toBe('hello-bridge');

    const writeResult = await kernel.runCell({
      code: "await write('written.txt', 'prelude-content')",
    });
    expect(requireOutput(writeResult).text).toBe('written');
    expect(readFileSync(join(root, 'written.txt'), 'utf8')).toBe('prelude-content');
  });

  it('bash 封装把命令透传给工具桥', async () => {
    const commands: string[] = [];
    const bashHandler: EvalToolHandler = ({ command }) => {
      commands.push(command ?? '');
      return `ran:${command}`;
    };
    bridge = createEvalToolBridge({
      registry: { bash: { operation: 'execute', run: bashHandler } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['bash'],
        rootDir: root,
        allowCommands: true,
      }),
    });
    kernel = await createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge });

    const result = await kernel.runCell({ code: "await bash('echo hi')" });

    expect(requireOutput(result).text).toBe('ran:echo hi');
    expect(commands).toEqual(['echo hi']);
  });

  it('附加 prelude 可安全注入且安装后允许用户覆盖全局', async () => {
    bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });
    kernel = await createJsKernel({
      perCellTimeoutMs: 2000,
      toolBridge: bridge,
      prelude: 'globalThis.extraValue = 7;',
    });

    const extra = await kernel.runCell({ code: 'extraValue' });
    expect(requireOutput(extra).text).toBe('7');

    const override = await kernel.runCell({
      code: "globalThis.read = () => 'custom'; read('note.txt')",
    });
    expect(requireOutput(override).text).toBe('custom');

    const stillTool = await kernel.runCell({ code: 'typeof tool' });
    expect(requireOutput(stillTool).text).toBe('function');
  });

  it('console 输出写入结果并在下一单元格前清空', async () => {
    kernel = await createJsKernel({ perCellTimeoutMs: 2000 });

    const first = await kernel.runCell({ code: 'console.log("hello", 6 * 7)' });
    expect(requireOutput(first).text).toContain('hello 42');

    const second = await kernel.runCell({ code: 'console.error("next")' });
    expect(requireOutput(second).text).toContain('error: next');
    expect(requireOutput(second).text).not.toContain('hello 42');
  });

  it('附加 prelude 语法错误时内核创建失败', async () => {
    bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    await expect(
      createJsKernel({ perCellTimeoutMs: 2000, toolBridge: bridge, prelude: 'const = ' }),
    ).rejects.toThrow('JS 前导代码执行失败');
  });
});
