/**
 * @jest-environment node
 */
import { assertPublicHttpUrl, isPrivateAddress } from '../httpGuard';
import { performSandboxHttp } from '../http';

describe('plugin sandbox http guard', () => {
  it.each([
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '240.0.0.1',
    '::',
    '::1',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
  ])('识别私有或保留地址 %s', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])(
    '识别公网地址 %s',
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );

  it('拒绝私网字面地址与 localhost', async () => {
    await expect(assertPublicHttpUrl('http://127.0.0.1:6800/')).rejects.toThrow(
      '禁止访问',
    );
    await expect(assertPublicHttpUrl('http://[::1]/')).rejects.toThrow(
      '禁止访问',
    );
    await expect(assertPublicHttpUrl('http://localhost/')).rejects.toThrow(
      '禁止访问',
    );
  });

  it('允许公网字面地址', async () => {
    const url = await assertPublicHttpUrl('https://8.8.8.8/dns-query');
    expect(url.hostname).toBe('8.8.8.8');
  });

  it('执行请求前拦截内网地址', async () => {
    await expect(
      performSandboxHttp({
        url: 'http://127.0.0.1:6800/jsonrpc',
        timeoutMs: 100,
      }),
    ).rejects.toThrow('禁止访问');
  });
});
