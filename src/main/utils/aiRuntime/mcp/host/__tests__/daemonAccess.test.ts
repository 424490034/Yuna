/**
 * @jest-environment node
 */
// info P8-04 daemon 契约预留：有客户端走 daemon，缺失时明确回退 in-process

import type {
  McpAttachRequest,
  McpStdioSpec,
  McpTunnel,
  McpUnitParams,
} from '../contract';
import {
  createMcpHostAccess,
  detectMcpDaemon,
  describeMcpHostMode,
  resolveMcpHostAccess,
  type McpDaemonClient,
} from '../daemon';

// info 夹具 spec
function spec(): McpStdioSpec {
  return {
    transport: 'stdio',
    command: 'node',
    args: [],
    cwd: 'C:\\work',
    env: {},
    spawnEnv: {},
    timeoutMs: 1000,
  };
}

// info attach 请求
function attachRequest(): McpAttachRequest {
  return {
    spec: spec(),
    era: 'modern',
    name: 'fixture',
    instance: 's1',
    idleMs: 0,
  };
}

// info 假隧道：记录关闭
function fakeTunnel(): McpTunnel & { closed: boolean } {
  const tunnel = {
    closed: false,
    send: (): boolean => true,
    drained: async (): Promise<void> => {},
    start: (): void => {},
    close: (): void => {
      tunnel.closed = true;
    },
  };
  return tunnel;
}

describe('MCP host daemon access', () => {
  // info 无 daemon 时回退进程内 host
  it('缺失 daemon 时回退 local', () => {
    expect(detectMcpDaemon()).toBeUndefined();
    const selection = resolveMcpHostAccess();
    expect(selection.mode).toBe('local-fallback');
    expect(selection.access.shared).toBe(false);
    expect(createMcpHostAccess(null).mode).toBe('local-fallback');
    expect(describeMcpHostMode('local-fallback', 'modern')).toContain('in-process');
  });

  // info 有 daemon 时通过 call/open 访问
  it('daemon 客户端走 call 与 open', async () => {
    const opened: McpUnitParams[] = [];
    const tunnel = fakeTunnel();
    const client: McpDaemonClient = {
      call: async <T>(): Promise<T> => ({ era: 'legacy' }) as T,
      open: async (unit) => {
        opened.push(unit);
        return tunnel;
      },
      onReconnect: () => () => {},
    };
    const selection = createMcpHostAccess(client);
    expect(selection.mode).toBe('daemon');
    expect(selection.access.shared).toBe(true);
    await expect(selection.access.resolve(spec())).resolves.toEqual({ era: 'legacy' });

    const attachment = await selection.access.attach(attachRequest());
    expect(opened).toHaveLength(1);
    expect(opened[0].era).toBe('modern');
    attachment.release();
    expect(tunnel.closed).toBe(true);
    expect(describeMcpHostMode('daemon', 'modern')).toContain('daemon');
  });

  // info daemon resolve 错误按值返回并还原为传输错误
  it('daemon resolve 错误值转异常', async () => {
    const client: McpDaemonClient = {
      call: async <T>(): Promise<T> =>
        ({
          error: {
            code: 1001,
            message: 'host down',
            data: {
              transport: 'stdio',
              stage: 'connect',
              failure: 'timeout',
              retryable: false,
            },
          },
        }) as T,
      open: async () => fakeTunnel(),
      onReconnect: () => () => {},
    };
    const access = createMcpHostAccess(client).access;
    await expect(access.resolve(spec())).rejects.toMatchObject({
      name: 'MCPTransportError',
      failure: 'timeout',
    });
  });
});
