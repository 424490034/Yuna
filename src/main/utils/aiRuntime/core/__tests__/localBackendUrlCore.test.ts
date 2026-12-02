import { isLocalBackendBaseUrl, resolveProviderApiKey } from '../localBackendUrlCore';

describe('localBackendUrlCore', () => {
  it.each([
    'http://localhost:11434/v1',
    'http://127.0.0.1:1234/v1',
    'http://[::1]:8080/v1',
  ])('识别回环地址：%s', (url) => {
    expect(isLocalBackendBaseUrl(url)).toBe(true);
  });

  it.each([
    'https://api.openai.com/v1',
    'http://192.168.1.8:11434/v1',
    'not-a-url',
    '',
    undefined,
  ])('拒绝非回环地址：%s', (url) => {
    expect(isLocalBackendBaseUrl(url)).toBe(false);
  });

  it('回环空 Key 使用占位值', () => {
    expect(resolveProviderApiKey('', 'http://127.0.0.1:11434/v1')).toBe('local');
  });

  it('回环非空 Key 保留原值', () => {
    expect(resolveProviderApiKey('sk-user', 'http://[::1]:8080/v1')).toBe('sk-user');
  });

  it('远程空 Key 返回空串', () => {
    expect(resolveProviderApiKey('', 'https://api.openai.com/v1')).toBe('');
  });

  it('缺失 baseURL 空 Key 返回空串', () => {
    expect(resolveProviderApiKey('', undefined)).toBe('');
  });
});
