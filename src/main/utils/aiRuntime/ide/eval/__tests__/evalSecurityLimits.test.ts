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

describe('evalSecurity limits', () => {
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
  afterEach(() => {
    session?.dispose();
    session = null;
    workspace.cleanup();
  });

  it('代码超过字节上限时返回结构化错误且不截断执行', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      resources: { maxCodeBytes: 5 },
    });

    const blocked = await session.runCell({ code: 'while (true) {}' });

    expect(blocked.status).toBe('error');
    expect(blocked.resourceError?.code).toBe('code-too-large');
    expect(blocked.resourceError?.limit).toBe(5);
    expect(blocked.resourceError?.actual).toBe(15);
    expect(requireOutput(await session.runCell({ code: '1 + 1' })).text).toBe('2');
  });

  it('前置代码超过字节上限时创建会话失败', async () => {
    await expect(
      createEvalSession({
        language: 'js',
        perCellTimeoutMs: 1000,
        prelude: 'globalThis.tooLarge = 1;',
        resources: { maxPreludeBytes: 4 },
      }),
    ).rejects.toMatchObject({ code: 'prelude-too-large', limit: 4 });
  });

  it('超过最大单元格数时返回结构化错误', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      resources: { maxCells: 1 },
    });

    expect(requireOutput(await session.runCell({ code: '1 + 1' })).text).toBe('2');
    const blocked = await session.runCell({ code: '2 + 2' });

    expect(blocked.status).toBe('error');
    expect(blocked.resourceError?.code).toBe('max-cells-exceeded');
    expect(session.resourceReport().cells).toBe(1);
  });

  it('工具调用总数超过上限时返回结构化错误并记录审计', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      resources: { maxToolCalls: 1 },
      tools: {
        registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
        policy: createEvalToolPolicy({
          enabled: true,
          allowedTools: ['read'],
          rootDir: workspace.root,
        }),
      },
    });

    const first = await session.runCell({ code: "await read('note.txt')" });
    expect(requireOutput(first).text).toBe('hello-bridge');

    const second = await session.runCell({
      code: "let code; try { await read('note.txt') } catch (error) { code = error.code } code",
    });

    expect(requireOutput(second).text).toBe('call-limit-exceeded');
    expect(session.audit().some((record) => record.decision === 'call-limit-exceeded')).toBe(
      true,
    );
    expect(session.resourceReport().toolCalls).toBe(1);
  });

  it('死循环超时后会话可继续执行', async () => {
    session = await createEvalSession({ language: 'js', perCellTimeoutMs: 60 });

    const blocked = await session.runCell({ code: 'while (true) {}' });
    expect(blocked.status).toBe('timeout');
    expect(blocked.stopReason).toBe('cell-timeout');

    expect(requireOutput(await session.runCell({ code: '3 + 4' })).text).toBe('7');
  });

  it('释放后拒绝新单元格并报告已释放状态', async () => {
    const created = await createEvalSession({ language: 'js', perCellTimeoutMs: 1000 });
    created.dispose();

    expect(created.status()).toBe('disposed');
    await expect(created.runCell({ code: '1 + 1' })).rejects.toThrow('已释放');
  });

  it('JS 与 Python 会话之间互相隔离', async () => {
    // JS 会话
    const jsSession = await createEvalSession({ language: 'js', perCellTimeoutMs: 3000 });
    // Python 会话
    const pySession = await createEvalSession({ language: 'python', perCellTimeoutMs: 3000 });

    try {
      expect(requireOutput(await jsSession.runCell({ code: "var sharedMarker = 'js'; sharedMarker" })).text).toBe(
        'js',
      );
      expect(
        requireOutput(
          await pySession.runCell({ code: "globals().get('sharedMarker', 'missing')" }),
        ).text,
      ).toBe('missing');

      expect(requireOutput(await pySession.runCell({ code: "py_marker = 'python'" })).text).toBe(
        '',
      );
      expect(requireOutput(await jsSession.runCell({ code: 'typeof py_marker' })).text).toBe(
        'undefined',
      );
      expect(requireOutput(await jsSession.runCell({ code: 'sharedMarker' })).text).toBe('js');
    } finally {
      jsSession.dispose();
      pySession.dispose();
    }
  });
});
