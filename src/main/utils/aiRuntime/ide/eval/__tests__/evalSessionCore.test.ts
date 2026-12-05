import { createEvalApprovalLedger } from '../evalApprovalCore';
import { createEvalToolBridge } from '../evalToolBridgeCore';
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

describe('evalSessionCore', () => {
  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 目录路径
  let root = '';
  // 当前会话
  let session: EvalSession | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
    root = workspace.root;
  });

  // 每个用例后释放会话并清理目录
  afterEach(() => {
    session?.dispose();
    session = null;
    workspace.cleanup();
  });

  it('JS 会话保持状态并暴露语言与状态', async () => {
    session = await createEvalSession({ language: 'js', perCellTimeoutMs: 1000 });

    expect(session.language).toBe('js');
    expect(session.status()).toBe('ready');
    expect(requireOutput(await session.runCell({ code: 'var total = 40; total' })).text).toBe(
      '40',
    );
    expect(requireOutput(await session.runCell({ code: 'total + 2' })).text).toBe('42');
  });

  it('注入 JS 前置代码并作用到后续单元格', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      prelude: 'globalThis.sessionSeed = 9;',
    });

    expect(requireOutput(await session.runCell({ code: 'sessionSeed' })).text).toBe('9');
  });

  it('接受预构建工具桥并记录审计', async () => {
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      toolBridge: bridge,
    });

    const result = await session.runCell({ code: "await read('note.txt')" });

    expect(requireOutput(result).text).toBe('hello-bridge');
    expect(session.audit()).toHaveLength(1);
    expect(session.audit()[0]).toMatchObject({ tool: 'read', outcome: 'success' });
  });

  it('默认不开启工具访问', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      tools: { registry: { read: { operation: 'read', run: createReadHandler(root) } } },
    });

    const result = await session.runCell({
      code: "let code; try { await tool('read', { path: 'note.txt' }) } catch (error) { code = error.code } code",
    });

    expect(requireOutput(result).text).toBe('disabled');
    expect(session.audit()).toHaveLength(1);
    expect(session.audit()[0].decision).toBe('disabled');
  });

  it('审批回调通过后执行集成工具调用', async () => {
    // 已审批的工具名称
    const approvedTools: string[] = [];
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      tools: {
        registry: { read: { operation: 'read', run: createReadHandler(root) } },
        policy: createEvalToolPolicy({
          enabled: true,
          allowedTools: ['read'],
          rootDir: root,
          requireApproval: true,
        }),
        approval: (request) => {
          approvedTools.push(request.tool);
          return true;
        },
      },
    });

    const result = await session.runCell({ code: "await read('note.txt')" });

    expect(requireOutput(result).text).toBe('hello-bridge');
    expect(approvedTools).toEqual(['read']);
  });

  it('暴露审批账本中的待审批记录', async () => {
    const ledger = createEvalApprovalLedger({ idFactory: () => 'pending-read' });
    ledger.request({ tool: 'read' });
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 1000,
      tools: {
        registry: { read: { operation: 'read', run: createReadHandler(root) } },
        policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
        ledger,
      },
    });

    expect(session.pendingApprovals().map((record) => record.requestId)).toEqual(['pending-read']);
    ledger.approve('pending-read');
    expect(session.pendingApprovals()).toHaveLength(0);
  });

  it('空闲超时中止单元格并释放槽位', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 5000,
      totalBudgetMs: 30000,
      idleTimeoutMs: 200,
    });

    const blocked = await session.runCell({ code: 'await new Promise(() => {})' });

    expect(blocked.status).toBe('timeout');
    expect(blocked.stopReason).toBe('idle-timeout');
    expect(blocked.error?.name).toBe('EvalIdleTimeoutError');
    expect(requireOutput(await session.runCell({ code: '5 + 6' })).text).toBe('11');
    expect(session.resourceReport().cells).toBe(2);
  });

  it('工具调用活动心跳阻止空闲超时', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 5000,
      totalBudgetMs: 30000,
      idleTimeoutMs: 200,
      tools: {
        registry: {
          slow: {
            operation: 'execute',
            run: async () => {
              await new Promise<void>((resolve) => setTimeout(resolve, 80));
              return 'tick';
            },
          },
        },
        policy: createEvalToolPolicy({
          enabled: true,
          allowedTools: ['slow'],
          rootDir: root,
          allowCommands: true,
        }),
      },
    });

    const result = await session.runCell({
      code: "await tool('slow'); await tool('slow'); await tool('slow'); 'done'",
    });

    expect(requireOutput(result).text).toBe('done');
  });

  it('并发提交单元格时串行执行并报告资源状态', async () => {
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 80,
      totalBudgetMs: 5000,
      memoryLimitBytes: 16 * 1024 * 1024,
    });

    const blocked = session.runCell({ code: 'await new Promise(() => {})' });
    const next = session.runCell({ code: '2 + 2' });
    const [blockedResult, nextResult] = await Promise.all([blocked, next]);

    expect(blockedResult.status).toBe('timeout');
    expect(requireOutput(nextResult).text).toBe('4');
    const report = session.resourceReport();
    expect(report.cells).toBe(2);
    expect(report.peakConcurrentCells).toBe(1);
    expect(report.maxConcurrentCells).toBe(1);
    expect(report.memoryLimitBytes).toBe(16 * 1024 * 1024);
    expect(report.totalBudgetMs).toBe(5000);
  });
});
