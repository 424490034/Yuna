// info C3 测试：会话初始化与能力类更新触发 persistHandshake（握手能力缓存落库）

import { CodeCliAcpService } from '../service';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type { AcpEventPayload, AcpSessionInit, NormalizedAcpUpdate } from '../../../../shared/types/codeCliAcp';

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
    supportsYolo: true,
    spawnEnvKeys: [],
  };
}

// info 构造会话初始化数据（带模型/模式/配置项）
function makeInit(sid: string, configOptions: unknown[] = []): AcpSessionInit {
  return {
    acpSessionId: sid,
    models: [{ modelId: 'm1', name: 'M1' }],
    currentModelId: 'm1',
    modes: [{ id: 'code', name: 'Code', available: true }],
    currentModeId: 'code',
    configOptions: configOptions as never,
    authMethods: [],
  };
}

// info 构造 service（捕获 persistHandshake 调用）
function makeService() {
  const persistHandshake = jest.fn();
  const conn = {
    initialize: jest.fn(async () => ({ protocolVersion: 1, authMethods: [] })),
    newSession: jest.fn(async () => makeInit('sid-1')),
    loadSession: jest.fn(async () => null),
    sendPrompt: jest.fn(async () => ({ stopReason: 'end_turn' })),
    cancel: jest.fn(),
    kill: jest.fn(async () => undefined),
    onUpdate: null as ((u: NormalizedAcpUpdate) => void) | null,
    onExit: null as ((code: number | null) => void) | null,
  };
  const service = new CodeCliAcpService({
    maxActiveSessions: 3,
    persistHandshake,
    createConnection: async () => conn as never,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset(),
    publish: (_payload: AcpEventPayload) => undefined,
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: 'rules', skillIndex: 'skills' }),
  });
  return { service, conn, persistHandshake };
}

describe('CodeCliAcpService 握手能力缓存落库（C3）', () => {
  it('会话初始化后按 cliId 落库模型/模式快照', async () => {
    const { service, persistHandshake } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    expect(persistHandshake).toHaveBeenCalledWith(
      CodeCli.CLAUDE_CODE,
      expect.objectContaining({
        availableModels: expect.anything(),
        availableModes: expect.anything(),
      }),
    );
  });

  it('能力类更新增量落库（可用命令）', async () => {
    const { service, conn, persistHandshake } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    persistHandshake.mockClear();
    conn.onUpdate?.({ kind: 'available_commands_update', commands: [{ name: 'review' }] });
    expect(persistHandshake).toHaveBeenCalledWith(CodeCli.CLAUDE_CODE, {
      availableCommands: [{ name: 'review' }],
    });
  });

  it('非能力类更新不落库', async () => {
    const { service, conn, persistHandshake } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    persistHandshake.mockClear();
    conn.onUpdate?.({ kind: 'message_delta', text: 'hi' });
    expect(persistHandshake).not.toHaveBeenCalled();
  });
});
