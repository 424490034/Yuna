// info MCP 授权治理内核测试：重新授权顺序、失败分支与取消授权状态
import { runMcpReauthorize, runMcpUnauthorize } from '../mcpAuthGovernanceCore';

describe('runMcpReauthorize', () => {
  it('清空凭据 → 断开 → 重连成功后返回 connected', async () => {
    const calls: string[] = [];
    const result = await runMcpReauthorize({
      clearCredentials: async () => {
        calls.push('clear');
      },
      disconnect: async () => {
        calls.push('disconnect');
      },
      connect: async () => {
        calls.push('connect');
        return { status: 'connected' };
      },
    });
    expect(result).toEqual({ ok: true, status: 'connected' });
    expect(calls).toEqual(['clear', 'disconnect', 'connect']);
  });

  it('清空凭据失败时不再重连', async () => {
    const connect = jest.fn(async () => ({ status: 'connected' }));
    const result = await runMcpReauthorize({
      clearCredentials: async () => {
        throw new Error('store locked');
      },
      disconnect: async () => undefined,
      connect,
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe('error');
    expect(result.error).toContain('store locked');
    expect(connect).not.toHaveBeenCalled();
  });

  it('断开失败不阻断重连', async () => {
    const result = await runMcpReauthorize({
      clearCredentials: async () => undefined,
      disconnect: async () => {
        throw new Error('socket closed');
      },
      connect: async () => ({ status: 'connected' }),
    });
    expect(result).toEqual({ ok: true, status: 'connected' });
  });

  it('重连返回非 connected 时按失败态返回错误文案', async () => {
    const result = await runMcpReauthorize({
      clearCredentials: async () => undefined,
      disconnect: async () => undefined,
      connect: async () => ({ status: 'error', error: '需要浏览器授权' }),
    });
    expect(result).toEqual({ ok: false, status: 'error', error: '需要浏览器授权' });
  });

  it('重连抛错时返回错误文案', async () => {
    const result = await runMcpReauthorize({
      clearCredentials: async () => undefined,
      disconnect: async () => undefined,
      connect: async () => {
        throw new Error('network down');
      },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('network down');
  });
});

describe('runMcpUnauthorize', () => {
  it('清空凭据并断开后返回 disconnected', async () => {
    const calls: string[] = [];
    const result = await runMcpUnauthorize({
      clearCredentials: async () => {
        calls.push('clear');
      },
      disconnect: async () => {
        calls.push('disconnect');
      },
    });
    expect(result).toEqual({ ok: true, status: 'disconnected' });
    expect(calls).toEqual(['clear', 'disconnect']);
  });

  it('清空凭据失败时保留错误', async () => {
    const result = await runMcpUnauthorize({
      clearCredentials: async () => {
        throw new Error('denied');
      },
      disconnect: async () => undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('denied');
  });

  it('断开失败时保留错误状态', async () => {
    const result = await runMcpUnauthorize({
      clearCredentials: async () => undefined,
      disconnect: async () => {
        throw new Error('close failed');
      },
    });
    expect(result).toEqual({ ok: false, status: 'error', error: '断开连接失败：close failed' });
  });
});
