// info MCP 形状适配测试：传输/启用/状态映射与更新字段保留
import type { CreateMcpServerParams } from '../../../../../../../../main/utils/aiRuntime/mcp/types';
import {
  toHostRuntime,
  toHostServer,
  toHostStatus,
  toHostTransport,
  toYunaCreatePayload,
  toYunaStatus,
  toYunaTransport,
  toYunaUpdatePayload,
} from '../mcpShapeAdapter';

// info 新增参数工厂
const createParams = (
  overrides: Partial<CreateMcpServerParams> = {},
): CreateMcpServerParams => ({
  name: 'demo',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'demo'],
  autoStart: false,
  autoApproveTools: [],
  disabledTools: [],
  disabledAutoApproveTools: [],
  isTrusted: false,
  sortOrder: 0,
  isActive: true,
  shareWithOpenclaw: false,
  ...overrides,
});

describe('mcpShapeAdapter', () => {
  it('transport 双向映射 http 与 streamableHttp', () => {
    expect(toHostTransport('http')).toBe('streamableHttp');
    expect(toHostTransport('stdio')).toBe('stdio');
    expect(toHostTransport('inMemory')).toBe('inMemory');
    expect(toYunaTransport('streamableHttp')).toBe('http');
    expect(toYunaTransport('sse')).toBe('sse');
    expect(toYunaTransport('stdio')).toBe('stdio');
  });

  it('enabled 与 isActive 双向映射', () => {
    const host = toHostServer({
      id: 's1',
      name: 'Demo',
      enabled: false,
      transport: 'http',
    });

    expect(host.isActive).toBe(false);
    expect(host.transport).toBe('streamableHttp');
    expect(toYunaCreatePayload(createParams({ isActive: false })).enabled).toBe(
      false,
    );
  });

  it('状态映射覆盖 reconnecting 与 pending-trust', () => {
    expect(toHostStatus('reconnecting')).toBe('reconnecting');
    expect(toHostStatus('pending-trust')).toBe('pending-trust');
    expect(toHostStatus('not_started')).toBe('disconnected');
    expect(toHostStatus('disabled')).toBe('disconnected');
    expect(toYunaStatus('reconnecting')).toBe('connecting');
    expect(toYunaStatus('pending-trust')).toBe('error');
    expect(toYunaStatus('disconnected')).toBe('stopped');
  });

  it('运行时映射工具计数与错误', () => {
    const runtime = toHostRuntime({
      id: 's1',
      status: 'connected',
      error: 'oops',
      tools: [{ name: 'a' }, { name: 'b' }],
    });

    expect(runtime).toEqual({
      serverId: 's1',
      status: 'connected',
      toolCount: 2,
      error: 'oops',
    });
  });

  it('更新载荷保留宿主扩展字段', () => {
    const payload = toYunaUpdatePayload(
      's1',
      { name: 'Renamed' },
      {
        id: 's1',
        name: 'Demo',
        autoApproveTools: ['read_file'],
        disabledTools: ['write_file'],
        disabledAutoApproveTools: ['delete_file'],
        isTrusted: true,
        sortOrder: 7,
        shareWithOpenclaw: true,
        transport: 'http',
      },
    );

    expect(payload).toMatchObject({
      id: 's1',
      name: 'Renamed',
      enabled: true,
      transport: 'http',
      autoApproveTools: ['read_file'],
      disabledTools: ['write_file'],
      disabledAutoApproveTools: ['delete_file'],
      isTrusted: true,
      sortOrder: 7,
      shareWithOpenclaw: true,
    });
  });

  it('新增载荷映射传输与启用态', () => {
    const payload = toYunaCreatePayload(
      createParams({ transport: 'streamableHttp', isActive: false }),
    );

    expect(payload.transport).toBe('http');
    expect(payload.enabled).toBe(false);
  });
});
