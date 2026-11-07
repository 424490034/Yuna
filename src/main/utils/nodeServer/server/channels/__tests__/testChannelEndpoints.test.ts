/**
 * testChannelEndpoints 单测：仅允许本机 http 测试端点。
 */
import { resolveLocalFakeEndpoint } from '../testChannelEndpoints';

/** 测试环境变量名 */
const ENV_NAME = 'YUNA_TEST_CHANNEL_ENDPOINT';

describe('resolveLocalFakeEndpoint', () => {
  afterEach(() => {
    delete process.env[ENV_NAME];
  });

  it('接受本机 http 地址并去除尾斜杠', () => {
    process.env[ENV_NAME] = 'http://127.0.0.1:18081/';
    expect(resolveLocalFakeEndpoint(ENV_NAME)).toBe('http://127.0.0.1:18081');
  });

  it('接受 localhost 与 IPv6 回环', () => {
    process.env[ENV_NAME] = 'http://localhost:18082';
    expect(resolveLocalFakeEndpoint(ENV_NAME)).toBe('http://localhost:18082');
    process.env[ENV_NAME] = 'http://[::1]:18082';
    expect(resolveLocalFakeEndpoint(ENV_NAME)).toBe('http://[::1]:18082');
  });

  it('拒绝非本机地址与 https', () => {
    process.env[ENV_NAME] = 'http://192.168.1.10:18081';
    expect(resolveLocalFakeEndpoint(ENV_NAME)).toBeNull();
    process.env[ENV_NAME] = 'https://127.0.0.1:18081';
    expect(resolveLocalFakeEndpoint(ENV_NAME)).toBeNull();
  });

  it('未设置或非法 URL 返回 null', () => {
    expect(resolveLocalFakeEndpoint(ENV_NAME)).toBeNull();
    process.env[ENV_NAME] = 'not-a-url';
    expect(resolveLocalFakeEndpoint(ENV_NAME)).toBeNull();
  });
});
