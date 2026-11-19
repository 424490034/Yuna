/**
 * @jest-environment node
 */
// info CodeCliAcpService /session delete 测试：幂等关闭、不创建后继会话、待填写表单同步取消

import { CodeCliAcpService } from '../service';
import type { CodeCliAcpServiceDeps } from '../service';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type {
  AcpElicitationResponsePayload,
  AcpEventPayload,
  AcpSessionInit,
} from '../../../../shared/types/codeCliAcp';
import type { AcpElicitationRequest } from '../connection';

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
  return { acpSessionId: 'sid-1', models: [], modes: [], configOptions: [], authMethods: [] };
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
    onUpdate: null,
    onPermissionRequest: null,
    onElicitationRequest: null as
      | ((request: AcpElicitationRequest, respond: (response: AcpElicitationResponsePayload) => void) => void)
      | null,
  };
}

// info 构造 service + 事件记录 + 连接计数
async function makeService() {
  const conn = makeConn();
  const events: AcpEventPayload[] = [];
  const createConnection = jest.fn(async () => conn as never);
  const deps: CodeCliAcpServiceDeps = {
    maxActiveSessions: 2,
    now: () => 1_000_000,
    createConnection,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset(),
    publish: (payload) => events.push(payload),
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: '', skillIndex: '' }),
    elicitationTimeoutMs: 60_000,
  };
  const service = new CodeCliAcpService(deps);
  return { service, conn, events, createConnection };
}

describe('CodeCliAcpService deleteSession', () => {
  it('关闭会话并广播 session_deleted，不创建后继会话', async () => {
    const { service, events, createConnection } = await makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    expect(createConnection).toHaveBeenCalledTimes(1);

    await expect(service.deleteSession('t1')).resolves.toBe(true);
    expect(events.some((event) => event.lifecycle?.kind === 'session_deleted')).toBe(true);
    expect(service.getSnapshot('t1')).toBeNull();
    // info 删除后不立即重建：连接次数保持 1，后继由下一次 ensureSession 懒创建
    expect(createConnection).toHaveBeenCalledTimes(1);

    await expect(service.deleteSession('t1')).resolves.toBe(true);
    expect(createConnection).toHaveBeenCalledTimes(1);
  });

  it('删除时取消待填写 elicitation', async () => {
    const { service, conn } = await makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    const respond = jest.fn();
    conn.onElicitationRequest?.(
      {
        requestId: 'req-1',
        form: { message: '', fields: [], required: [], schema: {} },
        initialValues: {},
      },
      respond,
    );
    await service.deleteSession('t1');
    expect(respond).toHaveBeenCalledWith({ action: 'cancel' });
  });

  it('删除后下一次 ensureSession 懒创建新会话', async () => {
    const { service, createConnection } = await makeService();
    await service.startSession('t1', CodeCli.CLAUDE_CODE);
    await service.deleteSession('t1');
    const init = await service.ensureSession('t1', CodeCli.CLAUDE_CODE);
    expect(init.acpSessionId).toBe('sid-1');
    expect(createConnection).toHaveBeenCalledTimes(2);
  });
});
