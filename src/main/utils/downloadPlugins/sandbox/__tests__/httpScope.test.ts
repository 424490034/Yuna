/**
 * @jest-environment node
 */
import { performSandboxHttp } from '../http';

describe('plugin sandbox http scope', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('允许访问声明的作用域', async () => {
    fetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    const response = await performSandboxHttp(
      { url: 'https://8.8.8.8/data', method: 'GET' },
      { hostPermissions: ['https://8.8.8.8/*'], enforce: true },
    );
    expect(response.body).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('拒绝未声明域', async () => {
    await expect(
      performSandboxHttp(
        { url: 'https://1.1.1.1/data', method: 'GET' },
        { hostPermissions: ['https://8.8.8.8/*'], enforce: true },
      ),
    ).rejects.toThrow('不允许');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('重定向越界时拒绝继续请求', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://1.1.1.1/evil' },
      }),
    );
    await expect(
      performSandboxHttp(
        { url: 'https://8.8.8.8/data', method: 'GET' },
        { hostPermissions: ['https://8.8.8.8/*'], enforce: true },
      ),
    ).rejects.toThrow('不允许');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('非法作用域失败关闭', async () => {
    await expect(
      performSandboxHttp(
        { url: 'https://8.8.8.8/data', method: 'GET' },
        { hostPermissions: ['not-a-pattern'], enforce: true },
      ),
    ).rejects.toThrow('配置非法');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('未启用作用域时保持既有行为', async () => {
    fetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    const response = await performSandboxHttp({
      url: 'https://8.8.8.8/data',
      method: 'GET',
    });
    expect(response.status).toBe(200);
  });
});
