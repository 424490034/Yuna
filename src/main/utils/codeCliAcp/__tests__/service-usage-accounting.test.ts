/**
 * @jest-environment node
 */
// info CodeCliAcpService 用量/成本测试：增量入账、重放去重、子代理树合并、重载恢复

import { CodeCliAcpService } from '../service';
import type { CodeCliAcpServiceDeps } from '../service';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type { AcpEventPayload, AcpSessionInit } from '../../../../shared/types/codeCliAcp';
import type { AcpUsageSnapshot } from '../acpUsageCostCore';

// info 构造 preset
function makePreset(): CodeCliAcpPreset {
  return {
    kind: 'adapter',
    acpVersionPin: '1.0.0',
    acpBinName: 'fake-acp',
    acpArgs: [],
    handshakeTimeoutMs: 1_000,
    resumeKind: 'load',
    idleTtlMs: 60_000,
    supportsYolo: false,
    spawnEnvKeys: [],
  };
}

// info 构造会话初始化数据
function makeInit(): AcpSessionInit {
  return {
    acpSessionId: 'sid-1',
    models: [],
    modes: [],
    configOptions: [],
    authMethods: [],
    currentModelId: 'gpt-x',
  };
}

// info 构造连接桩
function makeConn() {
  return {
    initialize: jest.fn(async () => ({ protocolVersion: 1, authMethods: [] })),
    newSession: jest.fn(async () => makeInit()),
    loadSession: jest.fn(async () => null),
    sendPrompt: jest.fn(async () => ({ stopReason: 'end_turn' })),
    cancel: jest.fn(),
    kill: jest.fn(async () => undefined),
    onUpdate: null as ((update: unknown) => void) | null,
    onPermissionRequest: null,
    onElicitationRequest: null,
  };
}

// info 构造 service 与记账桩
function makeService(options: {
  restored?: AcpUsageSnapshot | null;
  subagent?: { treeCost: number; overlapCost: number } | null;
} = {}) {
  const conn = makeConn();
  const events: AcpEventPayload[] = [];
  const accounted: unknown[] = [];
  const persisted: AcpUsageSnapshot[] = [];
  const deps: CodeCliAcpServiceDeps = {
    maxActiveSessions: 2,
    now: () => 1_000_000,
    createConnection: jest.fn(async () => conn as never),
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset(),
    publish: (payload) => events.push(payload),
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: '', skillIndex: '' }),
    readAcpUsageSnapshot: () => options.restored ?? null,
    persistAcpUsageSnapshot: (_threadId, snapshot) => persisted.push(snapshot),
    onAcpUsage: (input) => accounted.push(input),
    readAcpSubagentSpend: () => options.subagent ?? null,
    turnIdleTimeoutMs: 0,
    turnStallWarnMs: 0,
  };
  const service = new CodeCliAcpService(deps);
  return { service, conn, events, accounted, persisted };
}

// info 推送一条 usage 更新
function pushUsage(conn: ReturnType<typeof makeConn>, usage: Record<string, unknown>) {
  conn.onUpdate?.({ kind: 'config_sync', usage });
}

describe('CodeCliAcpService 用量/成本核算', () => {
  it('usage 更新落快照并在回合末按增量入账一次', async () => {
    const { service, conn, accounted, persisted } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    pushUsage(conn, {
      used: 100,
      size: 200_000,
      inputTokens: 1_000,
      outputTokens: 200,
      cacheReadTokens: 100,
      cacheWriteTokens: 50,
      cost: { amount: 0.5, currency: 'USD' },
    });
    expect(persisted.at(-1)).toMatchObject({ inputTokens: 1_000, costAmount: 0.5 });
    await service.prompt('t1', [{ type: 'text', text: 'hi' }]);
    expect(accounted).toHaveLength(1);
    expect(accounted[0]).toMatchObject({
      threadId: 't1',
      modelId: 'gpt-x',
      usage: { inputTokens: 1_000, outputTokens: 200, cacheReadTokens: 100, cacheWriteTokens: 50 },
      costAmount: 0.5,
      costCurrency: 'USD',
    });
    // info 下一回合无新用量：不重复入账
    await service.prompt('t1', [{ type: 'text', text: 'again' }]);
    expect(accounted).toHaveLength(1);
  });

  it('同累计快照重放不重复入账，累计增长只记增量', async () => {
    const { service, conn, accounted } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    pushUsage(conn, { inputTokens: 1_000, outputTokens: 100, cost: { amount: 0.2, currency: 'USD' } });
    await service.prompt('t1', [{ type: 'text', text: 'a' }]);
    pushUsage(conn, { inputTokens: 1_000, outputTokens: 100, cost: { amount: 0.2, currency: 'USD' } });
    await service.prompt('t1', [{ type: 'text', text: 'b' }]);
    expect(accounted).toHaveLength(1);
    pushUsage(conn, { inputTokens: 1_600, outputTokens: 300, cost: { amount: 0.5, currency: 'USD' } });
    await service.prompt('t1', [{ type: 'text', text: 'c' }]);
    expect(accounted).toHaveLength(2);
    expect(accounted[1]).toMatchObject({
      usage: { inputTokens: 600, outputTokens: 200 },
      costAmount: 0.3,
    });
  });

  it('重启后按持久化快照补基线，不重复计历史成本', async () => {
    const restored: AcpUsageSnapshot = {
      inputTokens: 2_000,
      outputTokens: 400,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costAmount: 0.8,
      costCurrency: 'USD',
      updatedAt: 1,
    };
    const { service, conn, accounted } = makeService({ restored });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    pushUsage(conn, { inputTokens: 2_000, outputTokens: 400, cost: { amount: 0.8, currency: 'USD' } });
    await service.prompt('t1', [{ type: 'text', text: 'resume' }]);
    expect(accounted).toHaveLength(0);
    pushUsage(conn, { inputTokens: 2_500, outputTokens: 500, cost: { amount: 1.1, currency: 'USD' } });
    await service.prompt('t1', [{ type: 'text', text: 'next' }]);
    expect(accounted).toHaveLength(1);
    expect(accounted[0]).toMatchObject({
      usage: { inputTokens: 500, outputTokens: 100 },
      costAmount: 0.3,
    });
  });

  it('子代理树成本并入父 usage 下发，重合部分只计一次', async () => {
    const { service, conn, events } = makeService({ subagent: { treeCost: 2, overlapCost: 0.5 } });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    pushUsage(conn, { used: 10, size: 100, cost: { amount: 1, currency: 'USD' } });
    const usageEvent = events
      .filter((event) => event.update?.kind === 'config_sync' && event.update.usage)
      .at(-1);
    // info 父 1 + 树 2：父自身 0.5，树取 max(2,0.5)=2，合计 2.5
    expect(usageEvent?.update).toMatchObject({
      kind: 'config_sync',
      usage: { used: 10, total: 100, cost: { amount: 2.5, currency: 'USD' } },
    });
    // info 状态快照可回读合并成本
    expect(service.getSnapshot('t1')?.usage).toMatchObject({
      costAmount: 2.5,
      costCurrency: 'USD',
    });
  });
});
