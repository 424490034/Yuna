/**
 * @jest-environment node
 */
/**
 * 会话权限同步测试：三档权限映射、沙箱事件幂等、审批策略切换与交互门入口。
 */
import {
  configureCordisApprovalResolver,
  createCordisApprovalService,
  resetCordisApprovalResolver,
} from '../cordisApprovalService';
import {
  resolveCordisPermissionPolicy,
  syncCordisSessionPermission,
} from '../cordisPermissionSync';
import { runWithCordisInteraction } from '../cordisInteractionBridge';
import { bindDshRootContext, getDshAgentFacade, resetDshAgentFacades } from '../dshSessionCompat';
import { configureDshSessionEventHost } from '../dshSessionEventAuthority';
import {
  appendDshSessionSnapshotEvent,
  normalizeDshSessionSnapshotFields,
  readDshSessionLog,
  type DshSessionSnapshotFields,
} from '../../../../../../nodeServer/server/ideAsync/dshSessionSnapshot';

/** 根上下文服务读取桩 */
interface FakeRootContext {
  /** 按服务名返回实例 */
  get: (name: string) => unknown;
}

/** 记录事件最小形状 */
interface RecordedSessionEvent {
  /** 事件类型 */
  type?: string;
  /** 事件数据 */
  data?: { mode?: string };
}

/** 会话事件读取面 */
interface SessionEventReader {
  /** 当前会话日志事件 */
  ownEvents?: () => readonly RecordedSessionEvent[];
}

/** 读取会话日志中 sandbox/mode 事件序列 */
function readSandboxModes(session: unknown): string[] {
  const reader = session as SessionEventReader | null;
  const events = reader?.ownEvents?.() ?? [];
  return events
    .filter((event) => event.type === 'sandbox/mode')
    .map((event) => event.data?.mode ?? '');
}

/** 绑定测试根上下文（按服务名提供沙箱策略与审批服务） */
function bindRoot(services: { sandboxPolicy?: unknown; approval?: unknown }): void {
  bindDshRootContext({
    get: (name: string) => services[name as keyof typeof services],
  } satisfies FakeRootContext);
}

/** 构造按会话日志投影覆盖值的沙箱策略桩 */
function createSandboxPolicyStub(): {
  overrideOf: (session: unknown) => string | undefined;
} {
  return {
    overrideOf: (session) => {
      const modes = readSandboxModes(session);
      return modes.length > 0 ? modes[modes.length - 1] : undefined;
    },
  };
}

beforeEach(() => {
  let snapshotFields: DshSessionSnapshotFields = normalizeDshSessionSnapshotFields({}, {});
  configureDshSessionEventHost({
    read: threadId => readDshSessionLog(snapshotFields, threadId),
    append: (threadId, draft) => {
      const result = appendDshSessionSnapshotEvent(snapshotFields, threadId, draft);
      snapshotFields = result.fields;
      return result.event;
    },
  });
});

afterEach(() => {
  configureDshSessionEventHost(null);
  configureCordisApprovalResolver(null);
  resetCordisApprovalResolver();
  bindDshRootContext(undefined);
  resetDshAgentFacades();
});

describe('resolveCordisPermissionPolicy', () => {
  it('always 映射 danger-full-access + never，其余档位映射 workspace-write + ask', () => {
    expect(resolveCordisPermissionPolicy('always')).toEqual({
      sandboxMode: 'danger-full-access',
      approvalPolicy: 'never',
    });
    expect(resolveCordisPermissionPolicy('rules')).toEqual({
      sandboxMode: 'workspace-write',
      approvalPolicy: 'ask',
    });
    expect(resolveCordisPermissionPolicy('ask_every_time')).toEqual({
      sandboxMode: 'workspace-write',
      approvalPolicy: 'ask',
    });
  });
});

describe('syncCordisSessionPermission', () => {
  it('always 写入一次会话沙箱事件与 never 策略，且审批请求不调用宿主审批卡', async () => {
    const approval = createCordisApprovalService({ waterfall: async () => undefined });
    const sandboxPolicy = createSandboxPolicyStub();
    bindRoot({ sandboxPolicy, approval });
    const hostResolver = jest.fn(() => 'allowed-once' as const);
    configureCordisApprovalResolver(hostResolver);
    const facade = getDshAgentFacade('thread-perm-always', 'D:/ws');

    syncCordisSessionPermission({
      threadId: 'thread-perm-always',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'always',
    });
    syncCordisSessionPermission({
      threadId: 'thread-perm-always',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'always',
    });

    expect(readSandboxModes(facade.session)).toEqual(['danger-full-access']);
    expect(approval.overrideOf(facade.session)).toBe('never');
    const outcome = await approval.request({
      agent: { session: facade.session },
      toolName: 'cua_run_code',
      reason: 'escalate sandbox to danger-full-access: write presentation',
    });
    expect(outcome).toBe('rejected');
    expect(hostResolver).not.toHaveBeenCalled();
  });

  it('切回 rules / ask_every_time 恢复 workspace-write + ask 并允许询问宿主审批卡', async () => {
    const approval = createCordisApprovalService({ waterfall: async () => undefined });
    const sandboxPolicy = createSandboxPolicyStub();
    bindRoot({ sandboxPolicy, approval });
    const hostResolver = jest.fn(() => 'allowed-once' as const);
    configureCordisApprovalResolver(hostResolver);
    const facade = getDshAgentFacade('thread-perm-switch', 'D:/ws');

    syncCordisSessionPermission({
      threadId: 'thread-perm-switch',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'always',
    });
    syncCordisSessionPermission({
      threadId: 'thread-perm-switch',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'rules',
    });
    syncCordisSessionPermission({
      threadId: 'thread-perm-switch',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'rules',
    });
    syncCordisSessionPermission({
      threadId: 'thread-perm-switch',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'ask_every_time',
    });
    syncCordisSessionPermission({
      threadId: 'thread-perm-switch',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'always',
    });

    expect(readSandboxModes(facade.session)).toEqual([
      'danger-full-access',
      'workspace-write',
      'danger-full-access',
    ]);
    expect(approval.overrideOf(facade.session)).toBe('never');

    syncCordisSessionPermission({
      threadId: 'thread-perm-switch',
      workspaceRoot: 'D:/ws',
      shellPermissionMode: 'rules',
    });
    expect(approval.overrideOf(facade.session)).toBe('ask');
    const outcome = await approval.request({
      agent: { session: facade.session },
      toolName: 'cua_run_code',
    });
    expect(outcome).toBe('allowed-once');
    expect(hostResolver).toHaveBeenCalledTimes(1);
  });

  it('交互门入口按来源档位同步会话策略', async () => {
    const approval = createCordisApprovalService({ waterfall: async () => undefined });
    const sandboxPolicy = createSandboxPolicyStub();
    bindRoot({ sandboxPolicy, approval });
    const facade = getDshAgentFacade('thread-bridge', 'D:/ws');

    const result = await runWithCordisInteraction(
      {
        threadId: 'thread-bridge',
        signal: new AbortController().signal,
        workspaceRoot: 'D:/ws',
        shellPermissionMode: 'always',
        emit: () => undefined,
      },
      async () => 'done',
    );
    expect(result).toBe('done');
    expect(readSandboxModes(facade.session)).toEqual(['danger-full-access']);
    expect(approval.overrideOf(facade.session)).toBe('never');

    await runWithCordisInteraction(
      {
        threadId: 'thread-bridge',
        signal: new AbortController().signal,
        workspaceRoot: 'D:/ws',
        shellPermissionMode: 'ask_every_time',
        emit: () => undefined,
      },
      async () => undefined,
    );
    expect(readSandboxModes(facade.session)).toEqual(['danger-full-access', 'workspace-write']);
    expect(approval.overrideOf(facade.session)).toBe('ask');
  });
});
