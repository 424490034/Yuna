import { normalizeEvalSettings } from '../evalSettingsCore';
import { createEvalHostService } from '../evalHostServiceCore';
import type { EvalHostService } from '../evalHostServiceTypes';
import { createEvalToolBridgeWorkspace, createReadHandler } from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';
import {
  requireHostOutput,
  waitForPendingApproval,
} from './helpers/evalHostServiceTestUtils';

describe('evalHostServiceApproval', () => {
  jest.setTimeout(20000);

  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 当前宿主服务
  let service: EvalHostService | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
  });

  // 每个用例后释放服务并清理目录
  afterEach(() => {
    service?.dispose();
    service = null;
    workspace.cleanup();
  });

  // 创建启用读取的设置
  function createApprovalSettings(maxToolCalls = 50, requireApproval = true) {
    return normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 2000,
      totalBudgetMs: 5000,
      approvalTtlMs: 2000,
      maxToolCalls,
      allowedRoots: [workspace.root],
      toolPolicy: {
        enabled: true,
        allowedTools: ['read'],
        requireApproval,
        readOnly: true,
      },
    });
  }

  it('审批通过后继续执行工具调用并更新快照', async () => {
    service = createEvalHostService({
      settings: createApprovalSettings(),
      baseDir: workspace.root,
      registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
    });

    const runTask = service.run({ code: "await read('note.txt')" });
    // 等待中的审批记录
    const pending = await waitForPendingApproval(service);

    expect(pending).toMatchObject({ tool: 'read', status: 'pending' });
    expect(service.status().pendingApprovalCount).toBe(1);
    const approved = service.approve(pending.requestId, '允许读取');
    expect(approved).toMatchObject({ status: 'approved', decisionReason: '允许读取' });
    expect(service.pendingApprovals()).toHaveLength(0);

    const result = await runTask;
    expect(requireHostOutput(result).text).toBe('hello-bridge');
    expect(service.audit()).toHaveLength(1);
    expect(service.audit()[0]).toMatchObject({ tool: 'read', outcome: 'success' });
    expect(service.status().auditCount).toBe(1);
  });

  it('审批拒绝后返回审批失败并清空待审批', async () => {
    service = createEvalHostService({
      settings: createApprovalSettings(),
      baseDir: workspace.root,
      registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
    });

    const runTask = service.run({
      code: "let code; try { await read('note.txt') } catch (error) { code = error.code } code",
    });
    // 等待中的审批记录
    const pending = await waitForPendingApproval(service);
    const denied = service.deny(pending.requestId, '不允许读取');

    expect(denied).toMatchObject({ status: 'denied', decisionReason: '不允许读取' });
    expect(service.pendingApprovals()).toHaveLength(0);
    expect(requireHostOutput(await runTask).text).toBe('approval-denied');
    expect(service.audit()[0]).toMatchObject({ decision: 'approval-denied', outcome: 'denied' });
  });

  it('工具调用达到会话上限后拒绝并记录审计', async () => {
    service = createEvalHostService({
      settings: createApprovalSettings(1, false),
      baseDir: workspace.root,
      registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
    });

    const result = await service.run({
      code:
        "const first = await read('note.txt');" +
        "let code = 'none';" +
        "try { await read('note.txt') } catch (error) { code = error.code }" +
        "first + ':' + code",
    });

    expect(requireHostOutput(result).text).toBe('hello-bridge:call-limit-exceeded');
    expect(service.audit()).toHaveLength(2);
    expect(service.audit()[1]).toMatchObject({
      tool: 'read',
      decision: 'call-limit-exceeded',
      outcome: 'denied',
    });
  });
});
