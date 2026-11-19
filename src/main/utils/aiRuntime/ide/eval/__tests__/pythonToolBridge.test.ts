import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { createEvalToolBridge } from '../evalToolBridgeCore';
import { createEvalToolBridgePythonHandler } from '../evalToolBridgePythonCore';
import type { EvalToolHandlerContext } from '../evalToolBridgeTypes';
import { createEvalToolPolicy } from '../evalToolPolicyCore';
import { createPythonKernel } from '../pythonRunnerCore';
import type { PythonKernel } from '../pythonRunnerCore';

// 临时工作目录
let root = '';
// 当前 Python 内核
let kernel: PythonKernel | null = null;

// 每个用例前创建隔离目录
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'python-tool-bridge-'));
  writeFileSync(join(root, 'note.txt'), 'python-bridge', 'utf8');
});

// 每个用例后释放内核并清理目录
afterEach(async () => {
  kernel?.dispose();
  kernel = null;
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

// 真实文件读取处理器
function readHandler(context: EvalToolHandlerContext): string {
  if (!context.path) {
    throw new Error('缺少读取路径');
  }
  return readFileSync(resolve(root, context.path), 'utf8');
}

describe('pythonToolBridge', () => {
  jest.setTimeout(20000);

  it('Python 单元格通过宿主桥读取真实文件', async () => {
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: readHandler } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });
    kernel = await createPythonKernel({
      perCellTimeoutMs: 5000,
      cwd: root,
      toolHandler: createEvalToolBridgePythonHandler(bridge),
    });

    const result = await kernel.runCell({ code: "tool('read', path='note.txt')" });

    expect(result.status).toBe('ok');
    expect(result.output?.text).toContain('python-bridge');
  });

  it('Python 单元格收到工具拒绝时抛出结构化错误', async () => {
    const bridge = createEvalToolBridge({
      registry: {
        read: { operation: 'read', run: readHandler },
        edit: { operation: 'write', run: () => 'written' },
      },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });
    kernel = await createPythonKernel({
      perCellTimeoutMs: 5000,
      cwd: root,
      toolHandler: createEvalToolBridgePythonHandler(bridge),
    });

    const result = await kernel.runCell({ code: "tool('edit', path='note.txt')" });

    expect(result.status).toBe('error');
    expect(result.error?.message).toContain('tool-not-allowed');
  });

  it('未配置工具桥时 Python 调用返回明确错误', async () => {
    kernel = await createPythonKernel({ perCellTimeoutMs: 5000, cwd: root });

    const result = await kernel.runCell({ code: "tool('read', path='note.txt')" });

    expect(result.status).toBe('error');
    expect(result.error?.message).toContain('tool-bridge-unavailable');
  });
});
