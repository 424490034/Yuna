/**
 * @jest-environment node
 */
import tls from 'node:tls';
import type { AddressInfo } from 'node:net';
import type { LdapConfig } from '../auth/config';
import { createLdapClient, LdapError } from '../auth/ldap/client';
import { createTestPki } from './helpers/pki';

/** 构建 LDAP TLS 配置 */
const buildConfig = (port: number, caPem: string): LdapConfig => ({
  enabled: true,
  url: `ldaps://127.0.0.1:${port}`,
  startTls: false,
  tlsVerify: true,
  caFile: '',
  caPem,
  bindDn: '',
  bindPassword: '',
  userBase: 'ou=users,dc=example',
  userFilter: '(uid={{username}})',
  usernameAttribute: 'uid',
  displayNameAttribute: 'cn',
  emailAttribute: 'mail',
  groupAttribute: 'memberOf',
  timeoutMs: 300,
});

describe('LDAP TLS 证书链', () => {
  const pki = createTestPki();

  it('未知 CA 明确报证书链错误，私有 CA 可连接', async () => {
    const server = tls.createServer(
      { key: pki.serverKeyPem, cert: pki.serverCertPem },
      () => undefined,
    );
    const sockets = new Set<import('node:net').Socket>();
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const untrusted = createLdapClient({
        config: buildConfig(port, ''),
      });
      try {
        await untrusted.bind('', '');
        throw new Error('expected failure');
      } catch (error) {
        expect(error).toBeInstanceOf(LdapError);
        expect((error as LdapError).code).toBe('LDAP_TLS_CERT_ERROR');
      } finally {
        untrusted.close();
      }

      const trusted = createLdapClient({
        config: buildConfig(port, pki.caPem),
      });
      try {
        await trusted.bind('', '');
        throw new Error('expected timeout');
      } catch (error) {
        expect((error as LdapError).code).not.toBe('LDAP_TLS_CERT_ERROR');
      } finally {
        trusted.close();
      }
    } finally {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 15000);
});
