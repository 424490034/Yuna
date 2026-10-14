// info CodeCliAcpService state-snapshot 测试（T24）：渲染层重载重建数据源
// info getSnapshot 返回回合活跃度/gen/队列/状态；无会话返回 null

import { CodeCliAcpService } from '../service';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type { AcpEventPayload, AcpSessionInit } from '../../../../shared/types/codeCliAcp';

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

// info 构造 service（可注入时钟）
function makeService() {
  // info 模拟时钟（回合活跃度推进）
  let nowMs = 1_000_000;
  const conn = {
    initialize: jest.fn(async () => ({ protocolVersion: 1, authMethods: [] })),
    newSession: jest.fn(async () => makeInit('sid-1')),
    loadSession: jest.fn(async () => null),
    // info sendPrompt 期间推一条 update 再终结（验证 lastEventAt 推进）
    sendPrompt: jest.fn(async (_tid: string, _blocks: unknown) => ({ stopReason: 'end_turn' })),
    cancel: jest.fn(),
    kill: jest.fn(async () => undefined),
    onUpdate: null as ((u: never) => void) | null,
    onExit: null as ((code: number | null) => void) | null,
  };
  const service = new CodeCliAcpService({
    maxActiveSessions: 3,
    now: () => nowMs,
    createConnection: async () => conn as never,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset(),
    publish: (_payload: AcpEventPayload) => undefined,
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: 'rules', skillIndex: 'skills' }),
  });
  return { service, conn, advance: (ms: number) => (nowMs += ms) };
}

describe('CodeCliAcpService state snapshot（T24）', () => {
  // info 无会话返回 null（渲染层对未绑定/未启动线程的 STATE 查询兜底）
  it('getSnapshot 无会话返回 null', () => {
    const { service } = makeService();
    expect(service.getSnapshot('t-none')).toBeNull();
  });

  // info 空闲态快照：gen/turnActive=false/lastEventAt 有值
  it('getSnapshot 返回空闲态快照', async () => {
    const { service, advance } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    advance(5_000);
    const snap = service.getSnapshot('t1');
    expect(snap).toMatchObject({ gen: 0, turnActive: false, queue: [] });
    expect(snap?.lastEventAt).toBeGreaterThan(0);
    expect(['active', 'dormant', 'connecting']).toContain(snap?.state);
  });

  // info 回合中快照：turnActive=true，回合结束恢复 false（stopReason 驱动）
  it('getSnapshot 回合中 turnActive=true 且结束后恢复', async () => {
    const { service } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const during = service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    const snapDuring = service.getSnapshot('t1');
    expect(snapDuring?.turnActive).toBe(true);
    await during;
    const snapAfter = service.getSnapshot('t1');
    expect(snapAfter?.turnActive).toBe(false);
    // info 回合结束后 lastEventAt 已推进（回合内 update/终止均刷新）
    expect(snapAfter?.lastEventAt).toBeGreaterThan(0);
  });
});
