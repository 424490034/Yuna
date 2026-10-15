// info CodeCliAcpService binding 持久化回调测试（T20）：
// info 验证 binding 变更点（启动/恢复换 sid/gen+1/配置变更）触发 onBindingPersist

import { CodeCliAcpService } from '../service';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type { AcpEventPayload, AcpSessionInit } from '../../../../shared/types/codeCliAcp';
import type { CodeCliAcpBinding } from '../../../../shared/types/codeCliAcp';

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

// info 构造 service（注入 persist 收集器）
function makeService(opts?: {
  // info meta 型 resume（loadSession 返回新 sid）
  resumeKind?: 'meta' | 'load';
  // info 并发上限（LRU 驱逐路径用）
  maxActiveSessions?: number;
}) {
  const persisted: CodeCliAcpBinding[] = [];
  // info 连接记录（宽松类型：jest mock 逐字段定义）
  const conn = {
    initialize: jest.fn(async () => ({ protocolVersion: 1, authMethods: [] })),
    // info 首次 newSession 返回 sid-1；meta resume 的 loadSession 返回 sid-2
    newSession: jest.fn(async () => makeInit('sid-1')),
    loadSession: jest.fn(async () => (opts?.resumeKind === 'meta' ? makeInit('sid-2') : null)),
    sendPrompt: jest.fn(async () => ({ stopReason: 'end_turn' })),
    cancel: jest.fn(),
    kill: jest.fn(async () => undefined),
    onUpdate: null as ((u: never) => void) | null,
    onExit: null as ((code: number | null) => void) | null,
  };
  const service = new CodeCliAcpService({
    maxActiveSessions: opts?.maxActiveSessions ?? 3,
    now: () => 1_000_000,
    createConnection: async () => conn as never,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset({ resumeKind: opts?.resumeKind ?? 'load' }),
    publish: (_payload: AcpEventPayload) => undefined,
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: 'rules', skillIndex: 'skills' }),
    // info T20：binding 持久化回调（快照存储层注入）
    onBindingPersist: (binding) => {
      persisted.push({ ...binding });
    },
  });
  return { service, persisted, conn };
}

describe('CodeCliAcpService binding 持久化（T20）', () => {
  // info 启动会话：newSession 拿到 sid 后回写 binding
  it('startSession 成功后回写 binding（sid 固化）', async () => {
    const { service, persisted } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    expect(persisted.length).toBeGreaterThanOrEqual(1);
    const last = persisted[persisted.length - 1]!;
    expect(last).toMatchObject({ threadId: 't1', cliId: CodeCli.CLAUDE_CODE, acpSessionId: 'sid-1' });
  });

  // info 配置变更：setConfig 更新 model 后回写
  it('setConfig 变更 model 后回写 binding', async () => {
    const { service, persisted } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    persisted.length = 0;
    await service.setConfig('t1', { model: 'm2' });
    const last = persisted[persisted.length - 1]!;
    expect(last.model).toBe('m2');
  });

  // info 挂起唤醒：LRU 驱逐置 dormant 后 wake → gen+1 回写（渲染层据此丢弃旧代次事件）
  it('wake 后回写 gen+1 的 binding', async () => {
    const { service, persisted } = makeService({ maxActiveSessions: 1 });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    // info 并发超限触发 LRU 挂起 t1（kill → dormant），随后手动唤醒
    await service.startSession('t2', CodeCli.QWEN_CODE);
    const genBefore = persisted[persisted.length - 1]!.gen;
    await service.wake('t1');
    const last = persisted[persisted.length - 1]!;
    expect(last.gen).toBe(genBefore + 1);
  });

  // info meta resume 换 sid：唤醒后回写新 sid
  it('meta resume 分配新 sid 后回写', async () => {
    const { service, persisted } = makeService({ resumeKind: 'meta', maxActiveSessions: 1 });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const sidBefore = persisted[persisted.length - 1]!.acpSessionId;
    await service.startSession('t2', CodeCli.QWEN_CODE);
    await service.wake('t1');
    const last = persisted[persisted.length - 1]!;
    expect(last.acpSessionId).not.toBe(sidBefore);
  });
});
