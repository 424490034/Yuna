import { createEvalToolPolicy } from '../evalToolPolicyCore';
import { createEvalSession } from '../evalSessionCore';
import type { EvalSession, EvalSessionCellResult } from '../evalSessionCore';
import type { EvalCellOutput } from '../evalTypes';
import {
  createEvalToolBridgeWorkspace,
  createReadHandler,
} from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';

// 断言结果成功并返回输出
function requireOutput(result: EvalSessionCellResult): EvalCellOutput {
  expect(result.status).toBe('ok');
  if (!result.output) {
    throw new Error(`cell ${result.cellId} 缺少输出`);
  }
  return result.output;
}

describe('evalSessionCore Python', () => {
  jest.setTimeout(20000);

  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 当前会话
  let session: EvalSession | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
  });

  // 每个用例后释放会话并清理目录
  afterEach(async () => {
    session?.dispose();
    session = null;
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    workspace.cleanup();
  });

  it('Python 会话保持解释器状态并暴露语言', async () => {
    session = await createEvalSession({ language: 'python', perCellTimeoutMs: 3000 });

    expect(session.language).toBe('python');
    expect(session.status()).toBe('ready');
    expect(requireOutput(await session.runCell({ code: 'x = 1' })).text).toBe('');
    expect(requireOutput(await session.runCell({ code: 'x + 1' })).text).toBe('2');
    expect(requireOutput(await session.runCell({ code: 'print(x + 10)' })).text).toBe('11');
  });

  it('注入 Python 前置代码并作用到后续单元格', async () => {
    session = await createEvalSession({
      language: 'python',
      perCellTimeoutMs: 3000,
      prelude: 'session_seed = 9',
    });

    expect(requireOutput(await session.runCell({ code: 'session_seed * 2' })).text).toBe('18');
  });

  it('Python 会话通过集成工具桥读取真实文件', async () => {
    session = await createEvalSession({
      language: 'python',
      perCellTimeoutMs: 3000,
      python: { cwd: workspace.root },
      tools: {
        registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
        policy: createEvalToolPolicy({
          enabled: true,
          allowedTools: ['read'],
          rootDir: workspace.root,
        }),
      },
    });

    const result = await session.runCell({ code: "tool('read', path='note.txt')" });

    expect(requireOutput(result).text).toContain('hello-bridge');
    expect(session.audit()).toHaveLength(1);
  });
});
