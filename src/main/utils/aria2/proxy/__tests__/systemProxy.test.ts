// info 系统代理导入：本机地址必须默认直连，避免系统代理拦截 localhost 下载

import SystemProxyDetector from '../../core/SystemProxyDetector';
import { importSystemProxy, parseProxyEnvironment } from '../systemProxy';

describe('system proxy', () => {
  it('系统代理导入时追加本机直连地址', async () => {
    const detector = new SystemProxyDetector();
    jest.spyOn(detector, 'detect').mockResolvedValue({
      proxyUrl: 'http://127.0.0.1:10808',
    });

    const result = await importSystemProxy(detector, {});

    expect(result).toMatchObject({
      protocol: 'http',
      host: '127.0.0.1',
      port: 10808,
    });
    expect(result?.bypass).toEqual(
      expect.arrayContaining(['localhost', '127.0.0.1', '::1']),
    );
  });

  it('环境变量代理保留用户 bypass 并追加本机直连地址', () => {
    const result = parseProxyEnvironment({
      HTTPS_PROXY: 'http://127.0.0.1:10809',
      NO_PROXY: '.example.com',
    });

    expect(result?.bypass).toEqual(
      expect.arrayContaining(['.example.com', 'localhost', '127.0.0.1', '::1']),
    );
  });
});
