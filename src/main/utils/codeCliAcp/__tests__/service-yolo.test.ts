// info CodeCliAcpService YOLO 自动应答测试（T26）：
// info supportsYolo 门控 + yoloAutoAnswer 开关 + 自动应答 allow 系选项 + 快照携带 supportsYolo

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

// info 构造 service（conn 可触发权限回调）
function makeService(presetOverrides?: Partial<CodeCliAcpPreset>) {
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
    onPermissionRequest: null as
      | ((
          req: { toolCallId: string; kind: string; options: { optionId: string; name: string; kind: string }[] },
          respond: (optionId: string | null) => void,
        ) => void)
      | null,
  };
  const service = new CodeCliAcpService({
    maxActiveSessions: 3,
    now: () => 1_000_000,
    createConnection: async () => conn as never,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset(presetOverrides),
    publish: (payload) => events.push(payload),
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: 'rules', skillIndex: 'skills' }),
  });
  return {
    service,
    events,
    conn,
    /** 触发权限请求（模拟 CLI 反向 RPC） */
    firePermission: (options?: { optionId: string; name: string; kind: string }[]) => {
      conn.onPermissionRequest?.(
        {
          toolCallId: 'call-y1',
          kind: 'edit',
          options: options ?? [
            { optionId: 'allow', name: '允许', kind: 'allow_once' },
            { optionId: 'reject', name: '拒绝', kind: 'reject_once' },
          ],
        },
        (optionId) => responded.push(optionId),
      );
    },
    responded,
  };
}

describe('CodeCliAcpService YOLO 自动应答（T26）', () => {
  // info 开关开启 + preset 支持：权限到达自动应答 allow_once，不入挂起队列
  it('yoloAutoAnswer 开启时自动应答 allow 选项', async () => {
    const { service, responded, firePermission } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.setConfig('t1', { yoloAutoAnswer: true });
    firePermission();
    expect(responded).toEqual(['allow']);
    expect(service.listPendingPermissions('t1')).toHaveLength(0);
  });

  // info 开关关闭（默认）：正常入队等待人工应答
  it('yoloAutoAnswer 关闭时正常入队', async () => {
    const { service, responded, firePermission } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    firePermission();
    expect(responded).toEqual([]);
    expect(service.listPendingPermissions('t1')).toHaveLength(1);
  });

  // info preset 不支持 YOLO：setConfig 拒绝且不自动应答
  it('preset 不支持 YOLO 时开关被拒', async () => {
    const { service, responded, firePermission } = makeService({ supportsYolo: false });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await expect(service.setConfig('t1', { yoloAutoAnswer: true })).rejects.toThrow();
    firePermission();
    expect(responded).toEqual([]);
    expect(service.listPendingPermissions('t1')).toHaveLength(1);
  });

  // info 权限选项无 allow 系：入队防御（不发明空应答）
  it('无 allow 系选项时不自动应答', async () => {
    const { service, responded, firePermission } = makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.setConfig('t1', { yoloAutoAnswer: true });
    firePermission([
      { optionId: 'reject', name: '拒绝', kind: 'reject_once' },
      { optionId: 'reject_always', name: '始终拒绝', kind: 'reject_always' },
    ]);
    expect(responded).toEqual([]);
    expect(service.listPendingPermissions('t1')).toHaveLength(1);
  });

  // info STATE 快照携带 supportsYolo（渲染层开关门控数据源）
  it('getSnapshot 返回 supportsYolo', async () => {
    const { service } = makeService({ supportsYolo: false });
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    expect(service.getSnapshot('t1')?.supportsYolo).toBe(false);
  });
});
