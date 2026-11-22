/**
 * @jest-environment node
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFnosGateway } from '../platform/fnos/gateway';
import { createFnosFileAccess } from '../platform/fnos/files';
import type { FnosApi } from '../platform/fnos/api';
import { createSynologyAccounts } from '../platform/synology/accounts';
import type { DsmApi, DsmContext } from '../platform/synology/api';
import { createSynologyGateway } from '../platform/synology/gateway';
import {
  dsmPermission,
  parseSynologyRoots,
} from '../platform/synology/files';
import type { NasIdentity } from '../platform/nas/types';

/** 测试用 DSM 上下文 */
const dsmContext: DsmContext = {
  cookie: 'id=session-cookie',
  remoteAddress: '10.0.0.10',
  serverAddress: '10.0.0.2',
  serverPort: 5001,
  scheme: 'https',
  host: 'nas.example.com:5001',
  userAgent: 'jest',
};

/**
 * 创建 DSM 假接口
 * @returns DSM API
 */
const createDsmFake = (): DsmApi => async (_context, request) => {
  switch (request.kind) {
    case 'bootstrap':
      return { success: true, SynoToken: 'csrf-token' };
    case 'session':
      return { success: true, data: { username: 'alice' } };
    case 'account':
      return {
        success: true,
        data: { users: [{ name: 'alice', uid: 1001, expired: 'normal' }] },
      };
    case 'file':
      return {
        success: true,
        data: {
          files: [
            {
              path: request.path,
              isdir: false,
              additional: {
                real_path: `/volume1${request.path}`,
                perm: {
                  acl: {
                    read: true,
                    write: true,
                    append: false,
                    exec: false,
                    del: true,
                  },
                },
              },
            },
          ],
        },
      };
    default:
      return null;
  }
};

describe('fnOS 网关身份与文件 ACL', () => {
  it('校验网关身份头', async () => {
    const gateway = createFnosGateway();
    const identity = await gateway.authenticate({
      method: 'GET',
      headers: {
        'x-trim-userid': '1001',
        'x-trim-username': 'alice',
        'x-trim-isadmin': 'false',
      },
    });
    expect(identity).toEqual({
      platform: 'fnos',
      userId: '1001',
      username: 'alice',
      administrator: false,
    });
    expect(
      await gateway.authenticate({
        method: 'GET',
        headers: {
          'x-trim-userid': 'abc',
          'x-trim-username': 'alice',
          'x-trim-isadmin': 'true',
        },
      }),
    ).toBeNull();
    expect(
      await gateway.authenticate({
        method: 'GET',
        headers: {
          'x-trim-userid': '1001',
          'x-trim-username': 'alice',
        },
      }),
    ).toBeNull();
  });

  it('按平台 ACL 判断读写删权限', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'yuna-fnos-acl-'));
    try {
      const target = path.join(root, 'file.bin');
      await writeFile(target, 'data');
      const api: FnosApi = {
        async call(method) {
          if (method === 'trim.file.getSharedAccessibleFolders') {
            return { paths: [root] };
          }
          return [
            {
              path: target,
              readable: true,
              writable: false,
              deletable: false,
            },
          ];
        },
      };
      const access = createFnosFileAccess({ api, env: {} });
      const user: NasIdentity = {
        platform: 'fnos',
        userId: '1001',
        username: 'alice',
        administrator: false,
      };
      expect(await access.checkAccess(user, target, 'readable')).toBe(true);
      expect(await access.checkAccess(user, target, 'writable')).toBe(false);
      expect(await access.checkAccess(user, target, 'deletable')).toBe(false);
      expect(
        await access.checkAccess(
          { ...user, platform: 'synology' },
          target,
          'readable',
        ),
      ).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('Synology DSM 账号与文件校验', () => {
  it('仅接受本地管理员账号并生成账号代次', async () => {
    const accounts = createSynologyAccounts({
      api: createDsmFake(),
      epoch: async () => 'epoch-1',
      posix: async () => ({ uid: 1001, administrator: true }),
    });
    const identity = await accounts.authenticate(
      dsmContext,
      AbortSignal.timeout(1000),
    );
    expect(identity?.platform).toBe('synology');
    expect(identity?.userId).toBe('1001');
    expect(identity?.administrator).toBe(true);
    expect(identity?.accountRevision).toMatch(/^[a-f0-9]{64}$/);
  });

  it('拒绝非管理员或 UID 不一致的账号', async () => {
    const nonAdmin = createSynologyAccounts({
      api: createDsmFake(),
      epoch: async () => 'epoch-1',
      posix: async () => ({ uid: 1001, administrator: false }),
    });
    expect(
      await nonAdmin.authenticate(dsmContext, AbortSignal.timeout(1000)),
    ).toBeNull();
    const mismatch = createSynologyAccounts({
      api: createDsmFake(),
      epoch: async () => 'epoch-1',
      posix: async () => ({ uid: 2002, administrator: true }),
    });
    expect(
      await mismatch.authenticate(dsmContext, AbortSignal.timeout(1000)),
    ).toBeNull();
  });

  it('文件真实路径与 ACL 必须匹配', async () => {
    const accounts = createSynologyAccounts({
      api: createDsmFake(),
      epoch: async () => 'epoch-1',
      posix: async () => ({ uid: 1001, administrator: true }),
    });
    const identity = await accounts.authenticate(
      dsmContext,
      AbortSignal.timeout(1000),
    );
    if (!identity) {
      throw new Error('身份校验失败');
    }
    const file = await accounts.inspectFile(
      identity,
      '/volume1/share/file.bin',
      AbortSignal.timeout(1000),
    );
    expect(file?.isDirectory).toBe(false);
    expect(file?.acl.read).toBe(true);
    expect(file?.acl.del).toBe(true);
  });

  it('网关只接受完整 DSM 会话上下文', async () => {
    const accounts = createSynologyAccounts({
      api: createDsmFake(),
      epoch: async () => 'epoch-1',
      posix: async () => ({ uid: 1001, administrator: true }),
    });
    const gateway = createSynologyGateway({ accounts, timeoutMs: 1000 });
    const identity = await gateway.authenticate({
      method: 'GET',
      headers: {
        cookie: 'id=session-cookie',
        'x-yuna-dsm-remote-addr': '10.0.0.10',
        'x-yuna-dsm-server-addr': '10.0.0.2',
        'x-yuna-dsm-server-port': '5001',
        'x-yuna-dsm-scheme': 'https',
      },
    });
    expect(identity?.username).toBe('alice');
    expect(
      await gateway.authenticate({
        method: 'GET',
        headers: { cookie: 'id=session-cookie' },
      }),
    ).toBeNull();
  });
});

describe('DSM 目录配置与权限映射', () => {
  it('只接受卷内共享目录', () => {
    expect(parseSynologyRoots('{"roots":["/volume1/downloads"]}')).toEqual([
      '/volume1/downloads',
    ]);
    expect(() =>
      parseSynologyRoots('{"roots":["/etc/passwd"]}'),
    ).toThrow('非法路径');
  });

  it('目录写权限需要执行与追加权限', () => {
    const acl = {
      read: true,
      write: true,
      append: false,
      exec: true,
      del: false,
    };
    expect(dsmPermission(acl, 'writable', true)).toBe(false);
    expect(dsmPermission(acl, 'readable', true)).toBe(true);
    expect(dsmPermission(acl, 'deletable', true)).toBe(false);
  });
});
