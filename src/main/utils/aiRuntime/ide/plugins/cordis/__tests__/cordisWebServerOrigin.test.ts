/**
 * @jest-environment node
 */
// info cordis webServer origin 持有器单测：官方 listenedPort 与旧版 port 两态就绪。
import {
  getCordisWebServerOrigin,
  settleCordisWebServerOrigin,
  setCordisWebServerOrigin,
} from '../cordisWebServerOrigin';

afterEach(() => {
  setCordisWebServerOrigin(null);
});

describe('cordis webServer origin settle', () => {
  it('官方 dsh-host-webserver 的 listenedPort 命名就绪后记录 origin', async () => {
    await settleCordisWebServerOrigin({
      webServer: { listenedPort: 41234, getOrigin: () => 'http://127.0.0.1:41234' },
    });
    expect(getCordisWebServerOrigin()).toBe('http://127.0.0.1:41234');
  });

  it('旧版线的 port 命名同样就绪', async () => {
    await settleCordisWebServerOrigin({
      webServer: { port: 41235, getOrigin: () => 'http://127.0.0.1:41235' },
    });
    expect(getCordisWebServerOrigin()).toBe('http://127.0.0.1:41235');
  });

  it('无 getOrigin 的实例不记录（保持 null）', async () => {
    // info 该分支会走满 10s 探测窗：本用例仅验证字段缺失时的最终回落
    await settleCordisWebServerOrigin({ webServer: { listenedPort: 41236 } });
    expect(getCordisWebServerOrigin()).toBeNull();
  }, 15000);
});
