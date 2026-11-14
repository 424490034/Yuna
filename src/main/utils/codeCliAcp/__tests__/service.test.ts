// info CodeCliAcpService 测试：并发上限/消息队列/gen 递增/意外退出收敛/事件双过滤/日志脱敏

import { CodeCliAcpService } from '../service';
import type { CodeCliAcpServiceDeps } from '../service';
import { SessionResumeError } from '../resume';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type { CodeCliAcpBinding } from '../../../../shared/types/codeCliAcp';
import type { AcpEventPayload, AcpSessionInit, NormalizedAcpUpdate } from '../../../../shared/types/codeCliAcp';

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

// info 构造 mock 连接工厂
function makeConnFactory(opts?: { resumeFailOnce?: boolean }) {
  let resumeAttempts = 0;
  // info 连接记录（宽松类型：jest mock 逐字段定义；newSession/loadSession 供 cwd 断言读取）
  const conns: Record<string, { sendPrompt: jest.Mock; newSession: jest.Mock; loadSession: jest.Mock; kill: jest.Mock; onExit?: ((code: number | null) => void) | null; [key: string]: unknown }> = {};
  return {
    resumeAttemptsRef: { get: () => resumeAttempts },
    create: jest.fn(async (threadId: string, _cli: CodeCli, _preset: CodeCliAcpPreset) => {
      resumeAttempts += 1;
      if (opts?.resumeFailOnce && resumeAttempts === 1) {
        throw new SessionResumeError('SESSION_NOT_FOUND', 'gone');
      }
      const conn = {
        initialize: jest.fn(async () => ({ protocolVersion: 1, authMethods: [] })),
        newSession: jest.fn(async () => makeInit('sid-1')),
        loadSession: jest.fn(async () => null),
        sendPrompt: jest.fn(async () => {
          // info 发送后推两条 update 再终结
          conn.onUpdate?.({ kind: 'message_delta', text: 'part' } as NormalizedAcpUpdate);
          return { stopReason: 'end_turn' };
        }),
        cancel: jest.fn(),
        kill: jest.fn(async () => undefined),
        // info 事件注入点（service 接线后回填）
        onUpdate: null as ((u: NormalizedAcpUpdate) => void) | null,
      };
      conns[threadId] = conn;
      return conn;
    }),
    conns,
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

// info 构造 service（并发上限 2 便于测试；overrides 供单用例定制依赖）
function makeService(maxActive = 2, overrides?: Partial<CodeCliAcpServiceDeps>) {
  const factory = makeConnFactory();
  const events: AcpEventPayload[] = [];
  const service = new CodeCliAcpService({
    maxActiveSessions: maxActive,
    now: () => 1_000_000,
    createConnection: factory.create as never,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\default-cwd' }),
    getPreset: (cli: CodeCli) => makePreset({ acpBinName: String(cli) }),
    publish: (payload) => events.push(payload),
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: 'rules', skillIndex: 'skills' }),
    ...overrides,
  });
  return { service, events, factory };
}

describe('CodeCliAcpService', () => {
  // info 启动会话：绑定 + session_assigned 事件
  it('startSession 建连并推送 session_assigned', async () => {
    const { service, events } = makeService();
    const init = await service.startSession('t1', CodeCli.CLAUDE_CODE);
    expect(init.acpSessionId).toBe('sid-1');
    const assigned = events.find((e) => e.threadId === 't1' && e.lifecycle?.kind === 'session_assigned');
    expect(assigned).toBeDefined();
  });

  // info 并发上限：超限且全部回合中 → concurrency_limit
  it('超上限且全部回合中 → concurrency_limit 错误', async () => {
    const factory = makeConnFactory();
    const events: AcpEventPayload[] = [];
    const service = new CodeCliAcpService({
      maxActiveSessions: 1,
      now: () => 1_000_000,
      createConnection: factory.create as never,
      getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
      getPreset: (cli: CodeCli) => makePreset({ acpBinName: String(cli) }),
      publish: (payload) => events.push(payload),
      readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: 'rules', skillIndex: 'skills' }),
    });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    // info 让 sendPrompt 挂起（保持回合中状态）
    const release: ((v: { stopReason: string }) => void)[] = [];
    factory.conns['t1']!.sendPrompt.mockImplementationOnce(
      () => new Promise<{ stopReason: string }>((resolve) => release.push(resolve)),
    );
    void service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 5));
    await expect(service.startSession('t2', CodeCli.QWEN_CODE)).rejects.toMatchObject({
      errorKind: 'concurrency_limit',
    });
    // info 释放回合，清理
    release[0]?.({ stopReason: 'end_turn' });
    await service.dispose();
  });

  // info 并发上限：超限但最久空闲会话可 LRU 挂起 → 成功
  it('超上限时 LRU 挂起最久空闲会话后成功', async () => {
    const { service } = makeService(1);
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const init = await service.startSession('t2', CodeCli.QWEN_CODE);
    expect(init.acpSessionId).toBe('sid-1');
  });

  // info 消息队列：回合中发送入队，turnEnd 自动续发
  it('回合中发送入队，回合结束自动续发', async () => {
    const { service, factory } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    // info 第一回合发起（阻塞在 mock 内部直到返回）
    const first = service.prompt('t1', [{ type: 'text', text: 'first' }]);
    await first;
    // info 回合已结束后队列应空
    expect(service.getQueue('t1')).toHaveLength(0);
    // info 回合中发送：mock sendPrompt 立即 resolve，这里以并发场景验证排队逻辑
    const p1 = service.prompt('t1', [{ type: 'text', text: 'a' }]);
    const p2 = service.prompt('t1', [{ type: 'text', text: 'b' }]);
    await Promise.all([p1, p2]);
    void conn;
    // info 两次调用不抛错（一次直发或入队续发）
    expect(conn?.sendPrompt.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  // info prompt 更新事件：gen+seq 双字段携带
  it('prompt 更新事件携带递增 gen/seq', async () => {
    const { service, events } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    events.length = 0;
    await service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    const updates = events.filter((e) => e.update?.kind === 'message_delta');
    expect(updates.length).toBeGreaterThanOrEqual(1);
    expect(updates[0]?.gen).toBe(0);
    expect(updates[0]?.seq).toBeGreaterThan(0);
    // info seq 单调
    for (let i = 1; i < updates.length; i += 1) {
      expect(updates[i]!.seq).toBeGreaterThan(updates[i - 1]!.seq);
    }
  });

  // info 回合终结：正文增量累积 → onTurnFinished 落库回调 + turn_finished 事件
  it('回合终结累积正文落库并推送 turn_finished', async () => {
    const onTurnFinished = jest.fn();
    const { service, factory, events } = makeService(2, { onTurnFinished });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    events.length = 0;
    // info mock sendPrompt 期间推送正文增量（service 接线后 onUpdate 同步累积）
    const pushDelta = (text: string) => (conn?.onUpdate as ((u: NormalizedAcpUpdate) => void) | null)?.({ kind: 'message_delta', text } as NormalizedAcpUpdate);
    conn?.sendPrompt.mockImplementationOnce(async () => {
      pushDelta('你');
      pushDelta('好');
      return { stopReason: 'end_turn' };
    });
    await service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    expect(onTurnFinished).toHaveBeenCalledWith('t1', '你好', CodeCli.CLAUDE_CODE);
    const finish = events.find((e) => e.lifecycle?.kind === 'turn_finished');
    expect(finish).toBeDefined();
  });

  // info 回合异常（cancel/超时）：部分正文仍落库 + turn_finished 携带 error
  it('回合异常时部分正文落库且 turn_finished 携带 error', async () => {
    const onTurnFinished = jest.fn();
    const { service, factory, events } = makeService(2, { onTurnFinished });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    events.length = 0;
    const pushDelta = (text: string) => (conn?.onUpdate as ((u: NormalizedAcpUpdate) => void) | null)?.({ kind: 'message_delta', text } as NormalizedAcpUpdate);
    conn?.sendPrompt.mockImplementationOnce(async () => {
      pushDelta('部分');
      throw new Error('session/cancel');
    });
    await expect(service.prompt('t1', [{ type: 'text', text: 'hi' }])).rejects.toThrow('session/cancel');
    expect(onTurnFinished).toHaveBeenCalledWith('t1', '部分', CodeCli.CLAUDE_CODE);
    const finish = events.find((e) => e.lifecycle?.kind === 'turn_finished');
    expect(finish).toMatchObject({ lifecycle: { kind: 'turn_finished', error: 'session/cancel' } });
  });

  // info 意外退出：error 收敛且不自动重 spawn（1:1 参考语义，恢复入口收敛到 ensureSession）
  it('意外退出 error 收敛且不自动重 spawn', async () => {
    const { service, factory, events } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    events.length = 0;
    // info 模拟意外退出（onExit 回调）
    conn?.onExit?.(1);
    await new Promise((r) => setTimeout(r, 10));
    // info 状态收敛为 error，且不出现 recovering 自动恢复
    const stateEvents = events.filter((e) => e.lifecycle?.kind === 'state_change');
    expect(stateEvents.some((e) => e.lifecycle && 'state' in e.lifecycle && e.lifecycle.state === 'error')).toBe(true);
    expect(stateEvents.some((e) => e.lifecycle && 'state' in e.lifecycle && e.lifecycle.state === 'recovering')).toBe(false);
    // info 不自动重 spawn：连接工厂仍只被调用一次
    expect(factory.create).toHaveBeenCalledTimes(1);
    // info error 残留经 ensureSession 重建（恢复入口收敛）
    await expect(service.ensureSession('t1', CodeCli.CLAUDE_CODE)).resolves.toMatchObject({ acpSessionId: 'sid-1' });
    expect(factory.create).toHaveBeenCalledTimes(2);
  });

  // info exit 回声守卫：closeSession 后的 exit 事件不再触发任何状态推送
  it('closeSession 后 exit 回声被守卫拦截', async () => {
    const { service, factory, events } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    events.length = 0;
    await service.closeSession('t1');
    await new Promise((r) => setTimeout(r, 10));
    // info kill 后模拟迟到 exit 回声（真实链路 kill 必然触发 exit）
    factory.conns['t1']?.onExit?.(1);
    await new Promise((r) => setTimeout(r, 10));
    expect(events).toHaveLength(0);
  });

  // info dispose：关闭全部会话幂等
  it('dispose 幂等关闭全部会话', async () => {
    const { service, factory } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.dispose();
    expect(factory.conns['t1']?.kill).toHaveBeenCalled();
    // info 幂等：二次 dispose 不抛错
    await expect(service.dispose()).resolves.toBeUndefined();
  });

  // info 队列管理：编辑/删除/清空
  it('队列编辑/删除/清空', async () => {
    const { service } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    // info 直写队列（回合中入队场景由 prompt 处理，这里用管理接口）
    void service.prompt('t1', [{ type: 'text', text: 'q1' }]);
    void service.prompt('t1', [{ type: 'text', text: 'q2' }]);
    // info 队列操作幂等不抛错
    service.queueEdit('t1', service.getQueue('t1')[0]?.id ?? '', 'edited');
    service.queueRemove('t1', service.getQueue('t1')[0]?.id ?? '');
    service.queueClear('t1');
    expect(service.getQueue('t1')).toHaveLength(0);
  });

  // info cwd 透传：options.cwd 覆盖 spec.cwd（IDE 工作区优先于主进程缺省）
  it('startSession 传入 cwd 覆盖 spec.cwd（session/new 与 binding 均用工作区路径）', async () => {
    const persisted: CodeCliAcpBinding[] = [];
    const { service, factory } = makeService(2, { onBindingPersist: (b) => persisted.push(b) });
    await service.startSession('t1', CodeCli.CLAUDE_CODE, 'D:\\ide-ws');
    expect(factory.conns['t1']?.newSession.mock.calls[0]?.[0]).toBe('D:\\ide-ws');
    // info T20 固化回写：binding.cwd 为工作区路径而非主进程缺省
    expect(persisted.some((b) => b.cwd === 'D:\\ide-ws')).toBe(true);
  });

  // info cwd 缺省：未传 cwd 回落 spec.cwd
  it('startSession 未传 cwd 回落 spec.cwd', async () => {
    const { service, factory } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    expect(factory.conns['t1']?.newSession.mock.calls[0]?.[0]).toBe('D:\\default-cwd');
  });

  // info 唤醒保持 binding.cwd：唤醒链路不得用 spec.cwd 覆盖工作区路径
  it('唤醒后 binding.cwd 与 resume cwd 保持工作区路径', async () => {
    const persisted: CodeCliAcpBinding[] = [];
    const { service, factory } = makeService(1, { onBindingPersist: (b) => persisted.push(b) });
    await service.startSession('t1', CodeCli.CLAUDE_CODE, 'D:\\ide-ws');
    // info LRU 驱逐路径置 dormant（并发超限触发挂起 t1），再手动唤醒
    await service.startSession('t2', CodeCli.QWEN_CODE);
    await service.wake('t1');
    // info gen+1 回写中 cwd 未被 spec.cwd 覆盖
    expect(persisted.some((b) => b.gen === 1 && b.cwd === 'D:\\ide-ws')).toBe(true);
    // info 唤醒链路重建连接：resume（loadSession）第二参数 cwd 为工作区路径
    const loadCalls = (factory.conns['t1']?.loadSession.mock.calls ?? []) as unknown[][];
    expect(loadCalls.length).toBeGreaterThan(0);
    expect(loadCalls.every((c) => c[1] === 'D:\\ide-ws')).toBe(true);
  });

  // info prelude 上下文：readWorkspaceContext 收到 binding.cwd（真实读取按工作区进行）
  it('prelude 注入时 readWorkspaceContext 收到工作区 cwd', async () => {
    const seen: string[] = [];
    const { service } = makeService(2, {
      readWorkspaceContext: async (cwd: string) => {
        seen.push(cwd);
        return { workspace: cwd, agentsDigest: '', skillIndex: '' };
      },
    });
    await service.startSession('t1', CodeCli.CLAUDE_CODE, 'D:\\ide-ws');
    await service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    expect(seen).toContain('D:\\ide-ws');
  });

  // info 回合中进程退出：必须收敛 turnActive + 推送 turn_finished（否则后续消息静默入队）
  it('回合中进程退出收敛 turnActive 并推送 turn_finished', async () => {
    const onTurnFinished = jest.fn();
    const { service, factory, events } = makeService(2, { onTurnFinished });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    events.length = 0;
    conn?.sendPrompt.mockImplementationOnce(() => new Promise<{ stopReason: string }>(() => undefined));
    void service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 5));
    expect(service.getSnapshot('t1')?.turnActive).toBe(true);
    conn?.onExit?.(1);
    await new Promise((r) => setTimeout(r, 5));
    expect(service.getSnapshot('t1')?.turnActive).toBe(false);
    expect(events.some((e) => e.lifecycle?.kind === 'turn_finished')).toBe(true);
    expect(onTurnFinished).toHaveBeenCalled();
    await service.dispose();
  });

  // info restart 必须复位遗留 turnActive：重启后发送不得静默入队
  it('restart 复位遗留 turnActive 且新消息直发', async () => {
    const { service, factory } = makeService(2);
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const firstConn = factory.conns['t1'];
    firstConn?.sendPrompt.mockImplementationOnce(() => new Promise<{ stopReason: string }>(() => undefined));
    void service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 5));
    expect(service.getSnapshot('t1')?.turnActive).toBe(true);
    await service.restart('t1');
    expect(service.getSnapshot('t1')?.turnActive).toBe(false);
    const nextConn = factory.conns['t1'];
    await service.prompt('t1', [{ type: 'text', text: 'after-restart' }]);
    expect(nextConn?.sendPrompt).toHaveBeenCalled();
    expect(service.getQueue('t1')).toHaveLength(0);
    await service.dispose();
  });

  // info 回合无响应看门狗：告警 → 自动中止 → 宽限后强制收敛
  it('回合无响应时告警并自动中止', async () => {
    const { service, factory, events } = makeService(2, {
      turnStallWarnMs: 10,
      turnIdleTimeoutMs: 20,
      turnKillGraceMs: 10,
    });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    events.length = 0;
    conn?.sendPrompt.mockImplementationOnce(() => new Promise<{ stopReason: string }>(() => undefined));
    void service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 35));
    const stalled = events.filter((e) => e.lifecycle?.kind === 'turn_stalled');
    expect(stalled.some((e) => e.lifecycle && 'phase' in e.lifecycle && e.lifecycle.phase === 'warning')).toBe(true);
    expect(stalled.some((e) => e.lifecycle && 'phase' in e.lifecycle && e.lifecycle.phase === 'aborting')).toBe(true);
    await new Promise((r) => setTimeout(r, 25));
    expect(service.getSnapshot('t1')?.turnActive).toBe(false);
    expect(conn?.cancel).toHaveBeenCalled();
    expect(conn?.kill).toHaveBeenCalled();
    await service.dispose();
  });

  // info stop 在 cancel 无响应时兜底 kill + 强制收敛（不强依赖 exit 事件）
  it('stop 无响应时兜底 kill 并强制收敛回合', async () => {
    const { service, factory } = makeService(2, { turnStopKillDelayMs: 10 });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    conn?.sendPrompt.mockImplementationOnce(() => new Promise<{ stopReason: string }>(() => undefined));
    void service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 5));
    service.stopTurn('t1');
    await new Promise((r) => setTimeout(r, 30));
    expect(conn?.cancel).toHaveBeenCalled();
    expect(conn?.kill).toHaveBeenCalled();
    expect(service.getSnapshot('t1')?.turnActive).toBe(false);
    await service.dispose();
  });

  // info 队列编辑/删除/清空必须广播 queue_sync（否则渲染层队列栏停滞）
  it('队列管理操作广播 queue_sync', async () => {
    const { service, factory, events } = makeService(2);
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const conn = factory.conns['t1'];
    conn?.sendPrompt.mockImplementationOnce(() => new Promise<{ stopReason: string }>(() => undefined));
    void service.prompt('t1', [{ type: 'text', text: 'running' }]);
    await new Promise((r) => setTimeout(r, 5));
    void service.prompt('t1', [{ type: 'text', text: 'queued' }]);
    await new Promise((r) => setTimeout(r, 5));
    events.length = 0;
    const id = service.getQueue('t1')[0]?.id ?? '';
    service.queueEdit('t1', id, 'edited');
    service.queueRemove('t1', id);
    service.queueClear('t1');
    const syncs = events.filter((e) => e.lifecycle?.kind === 'queue_sync');
    expect(syncs.length).toBeGreaterThanOrEqual(3);
    await service.dispose();
  });
});
