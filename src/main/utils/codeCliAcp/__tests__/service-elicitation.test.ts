/**
 * @jest-environment node
 */
// info CodeCliAcpService elicitation 测试：字段投影广播 / 用户提交 / 超时提交当前值 / 无变更取消 / 关闭会话取消

import { CodeCliAcpService } from '../service';
import type { CodeCliAcpServiceDeps } from '../service';
import { CodeCli } from '../../../../shared/types/codeCli';
import type { CodeCliAcpPreset } from '../../../../shared/types/codeCli';
import type { AcpEventPayload, AcpSessionInit } from '../../../../shared/types/codeCliAcp';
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
    supportsYolo: true,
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
  };
}

// info 连接桩（含 elicitation 注入点）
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
      | ((request: AcpElicitationRequest, respond: (response: { action: string; content?: Record<string, unknown> }) => void) => void)
      | null,
  };
}

// info 构造 service + 连接 + 事件记录
async function makeService(timeoutMs = 40) {
  const conn = makeConn();
  const events: AcpEventPayload[] = [];
  const deps: CodeCliAcpServiceDeps = {
    maxActiveSessions: 2,
    now: () => 1_000_000,
    createConnection: async () => conn as never,
    getSpawnSpec: async (cli: CodeCli) => ({ command: String(cli), args: [], env: {}, cwd: 'D:\\ws' }),
    getPreset: () => makePreset(),
    publish: (payload) => events.push(payload),
    readWorkspaceContext: async () => ({ workspace: 'D:\\ws', agentsDigest: '', skillIndex: '' }),
    elicitationTimeoutMs: timeoutMs,
  };
  const service = new CodeCliAcpService(deps);
  await service.startSession('t1', CodeCli.CLAUDE_CODE);
  return { service, conn, events };
}

// info 构造 elicitation 请求（默认副本数 2）
function makeRequest(overrides?: Partial<AcpElicitationRequest>): AcpElicitationRequest {
  return {
    requestId: 'req-1',
    form: {
      message: '请确认',
      fields: [
        { name: 'replicas', title: '副本数', type: 'integer', required: true, defaultValue: 2, other: false },
        { name: 'target', title: '目标', type: 'string', required: false, other: false },
      ],
      required: ['replicas'],
      schema: {},
    },
    initialValues: { replicas: 2 },
    timeoutMs: 40,
    ...overrides,
  };
}

describe('CodeCliAcpService elicitation', () => {
  it('表单到达广播 elicitation_pending，并可按当前值提交', async () => {
    const { service, conn, events } = await makeService();
    const respond = jest.fn();
    conn.onElicitationRequest?.(makeRequest(), respond);
    const pending = events.find((event) => event.lifecycle?.kind === 'elicitation_pending');
    expect(pending?.lifecycle).toMatchObject({
      kind: 'elicitation_pending',
      list: [{ requestId: 'req-1', initialValues: { replicas: 2 } }],
    });

    service.updateElicitationValues('t1', 'req-1', { replicas: 3, target: 'prod' });
    expect(service.respondElicitation('t1', 'req-1', 'accept')).toBe(true);
    expect(respond).toHaveBeenCalledWith({ action: 'accept', content: { replicas: 3, target: 'prod' } });
    expect(events.some((event) => event.lifecycle?.kind === 'elicitation_closed')).toBe(true);
  });

  it('超时提交当前值（不丢用户输入）', async () => {
    const { service, conn } = await makeService(30);
    const respond = jest.fn();
    conn.onElicitationRequest?.(makeRequest({ timeoutMs: 30 }), respond);
    service.updateElicitationValues('t1', 'req-1', { replicas: 5 });
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    expect(respond).toHaveBeenCalledWith({ action: 'accept', content: { replicas: 5 } });
  });

  it('超时且无变更时取消，不改配置', async () => {
    const { conn } = await makeService(30);
    const respond = jest.fn();
    conn.onElicitationRequest?.(makeRequest({ timeoutMs: 30 }), respond);
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    expect(respond).toHaveBeenCalledWith({ action: 'cancel' });
  });

  it('关闭会话取消待填写表单', async () => {
    const { service, conn } = await makeService();
    const respond = jest.fn();
    conn.onElicitationRequest?.(makeRequest(), respond);
    await service.closeSession('t1');
    expect(respond).toHaveBeenCalledWith({ action: 'cancel' });
    expect(service.respondElicitation('t1', 'req-1', 'accept')).toBe(false);
  });

  it('重复 requestId 只保留最新表单并取消旧应答', async () => {
    const { service, conn } = await makeService();
    const first = jest.fn();
    const second = jest.fn();
    conn.onElicitationRequest?.(makeRequest(), first);
    conn.onElicitationRequest?.(makeRequest(), second);
    expect(first).toHaveBeenCalledWith({ action: 'cancel' });
    service.respondElicitation('t1', 'req-1', 'accept', { replicas: 9 });
    expect(second).toHaveBeenCalledWith({ action: 'accept', content: { replicas: 9 } });
  });
});
