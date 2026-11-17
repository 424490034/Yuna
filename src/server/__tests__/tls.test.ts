/**
 * @jest-environment node
 */
import { loadTlsConfig } from '../auth/tls';

describe('tls config', () => {
  it('未配置时返回 null', () => {
    expect(loadTlsConfig({ certFile: '', keyFile: '' })).toBeNull();
  });

  it('只配置证书或私钥时拒绝启动', () => {
    expect(() => loadTlsConfig({ certFile: 'cert.pem', keyFile: '' })).toThrow(
      '必须同时配置',
    );
    expect(() => loadTlsConfig({ certFile: '', keyFile: 'key.pem' })).toThrow(
      '必须同时配置',
    );
  });
});
