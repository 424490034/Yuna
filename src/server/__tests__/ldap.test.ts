/**
 * @jest-environment node
 */
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import type { LdapConfig } from '../auth/config';
import {
  decodeChildren,
  decodeElement,
  encodeApplication,
  encodeEnumerated,
  encodeInteger,
  encodeOctetString,
  encodeSequence,
  encodeSet,
  readInteger,
  readString,
} from '../auth/ldap/ber';
import { createLdapAuthenticator } from '../auth/ldap/authenticator';
import { LdapError } from '../auth/ldap/client';
import { applyFilterTemplate, escapeLdapValue, parseLdapFilter } from '../auth/ldap/filter';

/** 协议操作 */
interface ParsedRequest {
  /** 消息 ID */
  id: number;
  /** 操作标签 */
  tag: number;
  /** 操作元素 */
  operation: ReturnType<typeof decodeElement>;
  /** 帧 */
  frame: Buffer;
}

/** 构建绑定响应 */
const buildBindResponse = (id: number, code: number): Buffer =>
  encodeSequence([
    encodeInteger(id),
    encodeApplication(
      1,
      Buffer.concat([
        encodeEnumerated(code),
        encodeOctetString(''),
        encodeOctetString(''),
      ]),
    ),
  ]);

/** 构建属性 */
const buildAttribute = (name: string, values: string[]): Buffer =>
  encodeSequence([
    encodeOctetString(name),
    encodeSet(values.map((value) => encodeOctetString(value))),
  ]);

/**
 * 启动本地 LDAP 服务
 * @param options 行为选项
 * @returns 服务与端口
 */
const startLdapServer = async (options: {
  rejectPassword: string;
}): Promise<{ server: net.Server; port: number }> => {
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length > 0) {
        let element;
        try {
          element = decodeElement(buffer, 0);
        } catch {
          return;
        }
        if (element.end > buffer.length) {
          return;
        }
        const frame = buffer.subarray(0, element.end);
        buffer = buffer.subarray(element.end);
        const top = decodeElement(frame, 0);
        const children = decodeChildren(frame, top);
        if (children.length < 2) {
          continue;
        }
        const request: ParsedRequest = {
          id: readInteger(frame, children[0]),
          tag: children[1].tag,
          operation: children[1],
          frame,
        };
        if (request.tag === 0x60) {
          const bindChildren = decodeChildren(frame, request.operation);
          const dn = bindChildren[1] ? readString(frame, bindChildren[1]) : '';
          const password = bindChildren[2]
            ? readString(frame, bindChildren[2])
            : '';
          const blocked =
            dn.includes('uid=alice') && password === options.rejectPassword;
          socket.write(buildBindResponse(request.id, blocked ? 49 : 0));
          continue;
        }
        if (request.tag === 0x63) {
          const entry = encodeSequence([
            encodeInteger(request.id),
            encodeApplication(
              4,
              Buffer.concat([
                encodeOctetString('uid=alice,ou=users,dc=example'),
                encodeSequence([
                  buildAttribute('uid', ['alice']),
                  buildAttribute('cn', ['Alice Zhang']),
                  buildAttribute('mail', ['alice@example.com']),
                  buildAttribute('memberof', ['cn=devs,ou=groups,dc=example']),
                ]),
              ]),
            ),
          ]);
          const done = encodeSequence([
            encodeInteger(request.id),
            encodeApplication(
              5,
              Buffer.concat([
                encodeEnumerated(0),
                encodeOctetString(''),
                encodeOctetString(''),
              ]),
            ),
          ]);
          socket.write(Buffer.concat([entry, done]));
          continue;
        }
        if (request.tag === 0x42) {
          socket.end();
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { server, port };
};

/** 构建测试配置 */
const buildConfig = (port: number): LdapConfig => ({
  enabled: true,
  url: `ldap://127.0.0.1:${port}`,
  startTls: false,
  tlsVerify: true,
  caFile: '',
  bindDn: '',
  bindPassword: '',
  userBase: 'ou=users,dc=example',
  userFilter: '(uid={{username}})',
  usernameAttribute: 'uid',
  displayNameAttribute: 'cn',
  emailAttribute: 'mail',
  groupAttribute: 'memberOf',
  timeoutMs: 2000,
});

describe('LDAP 认证', () => {
  it('完成 simple bind 与 search 并映射身份', async () => {
    const { server, port } = await startLdapServer({ rejectPassword: '' });
    try {
      const authenticator = createLdapAuthenticator({
        config: buildConfig(port),
      });
      const identity = await authenticator.authenticate({
        username: 'alice',
        password: 'secret',
      });
      expect(identity.username).toBe('alice');
      expect(identity.displayName).toBe('Alice Zhang');
      expect(identity.email).toBe('alice@example.com');
      expect(identity.groups).toEqual(['cn=devs,ou=groups,dc=example']);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('绑定失败返回脱敏的凭据错误', async () => {
    const { server, port } = await startLdapServer({
      rejectPassword: 'secret',
    });
    try {
      const authenticator = createLdapAuthenticator({
        config: buildConfig(port),
      });
      await expect(
        authenticator.authenticate({ username: 'alice', password: 'secret' }),
      ).rejects.toMatchObject({ code: 'LDAP_INVALID_CREDENTIALS' });
      await expect(
        authenticator.authenticate({ username: 'alice', password: 'secret' }),
      ).rejects.toBeInstanceOf(LdapError);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('编码逻辑过滤器与转义断言值', () => {
    const filter = parseLdapFilter('(&(uid=alice)(memberOf=cn=dev*))');
    expect(filter[0]).toBe(0xa0);
    const top = decodeElement(filter, 0);
    const children = decodeChildren(filter, top);
    expect(children).toHaveLength(2);
    expect(children[0].tag).toBe(0xa3);
    expect(children[1].tag).toBe(0xa4);
    expect(escapeLdapValue('a*b(c)')).toBe('a\\2ab\\28c\\29');
    expect(applyFilterTemplate('(uid={{username}})', 'a*')).toBe(
      '(uid=a\\2a)',
    );
  });
});
