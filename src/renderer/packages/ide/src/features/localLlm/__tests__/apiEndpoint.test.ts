/**
 * 统一 API 端口展示计算测试。
 */
import { resolveUnifiedApiPort } from '../utils/apiEndpoint';

describe('resolveUnifiedApiPort', () => {
  it('未运行时显示配置端口而不是破折号或空端口', () => {
    const v = resolveUnifiedApiPort({ running: false, port: null }, 8765);
    expect(v.baseUrl).toBe('http://127.0.0.1:8765/v1');
    expect(v.displayPort).toBe(8765);
    expect(v.listeningPort).toBeNull();
  });

  it('运行中始终以实际监听端口为准（即使用户改了输入框尚未重启）', () => {
    const v = resolveUnifiedApiPort({ running: true, port: 18982 }, 19000);
    expect(v.displayPort).toBe(18982);
    expect(v.baseUrl).toBe('http://127.0.0.1:18982/v1');
    expect(v.listeningPort).toBe(18982);
  });

  it('停止后端口回落到配置端口而不会消失', () => {
    const running = resolveUnifiedApiPort({ running: true, port: 18982 }, 8765);
    expect(running.displayPort).toBe(18982);
    const stopped = resolveUnifiedApiPort({ running: false, port: null }, 8765);
    expect(stopped.displayPort).toBe(8765);
    expect(stopped.baseUrl).toBe('http://127.0.0.1:8765/v1');
  });
});
