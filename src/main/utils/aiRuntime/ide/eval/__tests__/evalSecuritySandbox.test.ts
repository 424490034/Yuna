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

// 读取工具调用的结构化错误代码
async function readToolErrorCode(session: EvalSession, path: string): Promise<string> {
  const code = `let code; try { await tool('read', { path: '${path}' }) } catch (error) { code = error.code } code`;
  return requireOutput(await session.runCell({ code })).text;
}

describe('evalSecurity sandbox', () => {
  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 当前会话
  let session: EvalSession | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
  });

  // 每个用例后释放会话并清理目录
  afterEach(() => {
    session?.dispose();
    session = null;
    workspace.cleanup();
  });

  it('沙箱内不暴露宿主全局对象', async () => {
    session = await createEvalSession({ language: 'js', perCellTimeoutMs: 1000 });

    const result = await session.runCell({
      code: '[typeof require, typeof process, typeof fetch, typeof Buffer, typeof module, typeof globalThis.__host].join(",")',
    });

    expect(requireOutput(result).text).toBe(
      'undefined,undefined,undefined,undefined,undefined,undefined',
    );
  });

  it('禁止通过 Function 构造器逃逸到宿主进程', async () => {
    session = await createEvalSession({ language: 'js', perCellTimeoutMs: 1000 });

    const result = await session.runCell({
      code: "(() => { try { Function('return process')(); return 'escaped' } catch (error) { return 'blocked' } })()",
    });

    expect(requireOutput(result).text).toBe('blocked');
  });

  it('工具访问默认关闭', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      tools: {
        registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
      },
    });

    expect(await readToolErrorCode(session, 'note.txt')).toBe('disabled');
  });

  it('拒绝逃逸作用域的路径', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      tools: {
        registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
        policy: createEvalToolPolicy({
          enabled: true,
          allowedTools: ['read'],
          rootDir: workspace.root,
        }),
      },
    });

    expect(await readToolErrorCode(session, '../outside.txt')).toBe('path-outside-scope');
  });

  it('拒绝网络访问', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      tools: {
        registry: { fetch: { operation: 'network', run: () => 'data' } },
        policy: createEvalToolPolicy({
          enabled: true,
          allowedTools: ['fetch'],
          rootDir: workspace.root,
        }),
      },
    });

    const result = await session.runCell({
      code: "let code; try { await tool('fetch', {}) } catch (error) { code = error.code } code",
    });

    expect(requireOutput(result).text).toBe('network-denied');
  });
});
