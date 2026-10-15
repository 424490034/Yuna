// info CodeCliAcpService 配置下发测试（T29 实测回填）：
// info setConfig 走 connection.setConfigOption（session/set_config_option）；失败抛错不落 binding；dormant 仅本地

import { CodeCliAcpService, AcpServiceError } from '../service';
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

// info 构造 service（conn.setConfigOption 可断言）
function makeService() {
  const events: AcpEventPayload[] = [];
  const conn = {
    initialize: jest.fn(async () => ({ protocolVersion: 1, authMethods: [] })),
    newSession: jest.fn(async () => makeInit('sid-1')),
    loadSession: jest.fn(async () => null),
    sendPrompt: jest.fn(async () => ({ stopReason: 'end_turn' })),
    cancel: jest.fn(),
    kill: jest.fn(async () => undefined),
    // info T29：config 切换下发（mock 记录调用参数）
    setConfigOption: jest.fn(async () => undefined),
    onUpdate: null as ((u: never) => void) | null,
    onExit: null as ((code: number | null) => void) | null,
    onPermissionRequest: null,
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
  return { service, conn, events };
}

describe('CodeCliAcpService 配置下发（T29 回填）', () => {
  // info active 会话：setConfig 经 conn.setConfigOption 下发（configId/value）并更新 binding
  it('setConfig model 经 setConfigOption 下发', async () => {
    const { service, conn } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.setConfig('t1', { model: 'haiku' });
    expect(conn.setConfigOption).toHaveBeenCalledWith('model', 'haiku');
    expect(service.getSnapshot('t1')).toMatchObject({ yoloAutoAnswer: false });
  });

  // info CLI 拒绝：setConfig 抛错且 binding 不落旧值污染
  it('setConfigOption 失败时 setConfig 抛错', async () => {
    const { service, conn } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    (conn.setConfigOption as jest.Mock).mockRejectedValueOnce(new Error('Invalid params'));
    await expect(service.setConfig('t1', { model: 'bad-model' })).rejects.toThrow(AcpServiceError);
  });

  // info mode 切换：configId='mode' 下发
  it('setConfig mode 下发 configId=mode', async () => {
    const { service, conn } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.setConfig('t1', { mode: 'acceptEdits' });
    expect(conn.setConfigOption).toHaveBeenCalledWith('mode', 'acceptEdits');
  });

  // info 'default' 语义：代表恢复 CLI 自身默认（显式下发会被 adapter 解析为内置模型而非用户配置默认），跳过下发并清空 binding
  it('setConfig model=default 不下发且 config_sync 不携带 model', async () => {
    const { service, conn, events } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.setConfig('t1', { model: 'haiku' });
    expect(conn.setConfigOption).toHaveBeenCalledTimes(1);
    await service.setConfig('t1', { model: 'default' });
    // info 不向 CLI 下发 'default'
    expect(conn.setConfigOption).toHaveBeenCalledTimes(1);
    // info 回推 config_sync 不携带 model（binding 已清空回到未选态）
    const syncs = events.filter((e) => e.update?.kind === 'config_sync');
    const last = syncs[syncs.length - 1];
    expect(last && last.update && last.update.kind === 'config_sync' && 'model' in last.update).toBe(false);
  });

  // info 空值语义同 'default'：跳过下发回到未选态
  it('setConfig model=空串 不下发', async () => {
    const { service, conn } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.setConfig('t1', { model: '' });
    expect(conn.setConfigOption).not.toHaveBeenCalled();
  });
});
