// info CodeCliAcpService 权限路由接线测试（T25）：
// info connection.onPermissionRequest → router.enqueue → permission_pending 事件；
// info answerPermission epoch 校验写回；close/dispose cancelAll

import { CodeCliAcpService } from '../service';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type {
  AcpEventPayload,
  AcpPermissionOption,
  AcpSessionInit,
} from '../../../../shared/types/codeCliAcp';

// info 构造 preset
function makePreset(overrides?: Partial<CodeCliAcpPreset>): CodeCliAcpPreset {
  return {
    kind: 'adapter',
    acpVersionPin: '1.0.0',
    acpBinName: 'fake-acp',
    acpArgs: [],
    handshakeTimeoutMs: 1_000,
    resumeKind: 'load',
    idleTtlMs: 60_000,
    supportsYolo: true,
    spawnEnvKeys: [],
    ...overrides,
  };
}

// info 构造会话初始化数据
function makeInit(sid: string): AcpSessionInit {
  return {
    acpSessionId: sid,
    models: [{ modelId: 'm1', name: 'M1' }],
    currentModelId: 'm1',
    modes: [{ id: 'code', name: 'Code', available: true }],
    currentModeId: 'code',
    configOptions: [],
    authMethods: [],
  };
}

// info 权限请求样例
function makeReq() {
  const options: AcpPermissionOption[] = [
    { optionId: 'allow', name: '允许', kind: 'allow_once' },
    { optionId: 'reject', name: '拒绝', kind: 'reject_once' },
  ];
  return {
    toolCallId: 'call-p1',
    kind: 'edit',
    options,
  };
}

// info 构造 service（conn 可触发权限回调）
function makeService() {
  const events: AcpEventPayload[] = [];
  // info respond 记录（写回断言）
  const responded: Array<string | null> = [];
  const conn = {
    initialize: jest.fn(async () => ({ protocolVersion: 1, authMethods: [] })),
    newSession: jest.fn(async () => makeInit('sid-1')),
    loadSession: jest.fn(async () => null),
    sendPrompt: jest.fn(async () => ({ stopReason: 'end_turn' })),
    cancel: jest.fn(),
    kill: jest.fn(async () => undefined),
    onUpdate: null as ((u: never) => void) | null,
    onExit: null as ((code: number | null) => void) | null,
    // info T25：service 接线赋值的权限回调（connection 可写属性模式）
    onPermissionRequest: null as
      | ((req: { toolCallId: string; kind: string; options: AcpPermissionOption[] }, respond: (optionId: string | null) => void) => void)
      | null,
  };
  const service = new CodeCliAcpService({
    maxActiveSessions: 3,
    now: () => 1_000_000,
    createConnection: async () => conn as never,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset(),
    publish: (payload) => events.push(payload),
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: 'rules', skillIndex: 'skills' }),
  });
  return {
    service,
    events,
    conn,
    /** 触发权限请求（模拟 CLI 反向 RPC） */
    firePermission: () => {
      conn.onPermissionRequest?.(makeReq(), (optionId) => responded.push(optionId));
    },
    responded,
  };
}

describe('CodeCliAcpService 权限路由接线（T25）', () => {
  // info 权限请求到达：推 permission_pending 事件 + listPending 可见
  it('权限请求到达推送 permission_pending 且可列举', async () => {
    const { service, events, firePermission } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    firePermission();
    const pending = events.filter((e) => e.threadId === 't1' && e.lifecycle?.kind === 'permission_pending');
    expect(pending.length).toBeGreaterThanOrEqual(1);
    const last = pending[pending.length - 1]!;
    expect((last.lifecycle as { list: { toolCallId: string }[] }).list[0]?.toolCallId).toBe('call-p1');
    expect(service.listPendingPermissions('t1')).toHaveLength(1);
  });

  // info 应答：epoch 匹配写回 selected 并收敛列表
  it('answerPermission epoch 匹配写回并收敛', async () => {
    const { service, events, firePermission, responded } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    firePermission();
    const entry = service.listPendingPermissions('t1')[0]!;
    events.length = 0;
    service.answerPermission('t1', entry.toolCallId, 'allow', entry.epoch);
    expect(responded).toEqual(['allow']);
    expect(service.listPendingPermissions('t1')).toHaveLength(0);
    const pending = events.filter((e) => e.lifecycle?.kind === 'permission_pending');
    expect(pending.length).toBe(1);
    expect((pending[0]!.lifecycle as { list: unknown[] }).list).toEqual([]);
  });

  // info epoch 不匹配：写回被拒（防误答）
  it('answerPermission epoch 不匹配返回 false 不写回', async () => {
    const { service, firePermission, responded } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    firePermission();
    const entry = service.listPendingPermissions('t1')[0]!;
    const ok = service.answerPermission('t1', entry.toolCallId, 'allow', entry.epoch + 1);
    expect(ok).toBe(false);
    expect(responded).toEqual([]);
  });

  // info 关闭会话：挂起权限全部取消（respond null）
  it('closeSession 取消全部挂起权限', async () => {
    const { service, firePermission, responded } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    firePermission();
    await service.closeSession('t1');
    expect(responded).toEqual([null]);
    expect(service.listPendingPermissions('t1')).toHaveLength(0);
  });

  // info 用户 stop：挂起权限全部取消（cancel→3s 升级 kill；权限不应滞留）
  it('stopTurn 取消全部挂起权限', async () => {
    jest.useFakeTimers();
    const { service, firePermission, responded } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    firePermission();
    service.stopTurn('t1');
    expect(responded).toEqual([null]);
    expect(service.listPendingPermissions('t1')).toHaveLength(0);
    // info 推进 3s 升级定时器（turnActive=false 不触发 kill，仅收敛 userStopped；避免 runAllTimers 死于内部扫描 interval）
    jest.advanceTimersByTime(3_000);
    jest.useRealTimers();
  });
});
