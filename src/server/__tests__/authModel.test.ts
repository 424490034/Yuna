/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAuditLog } from '../auth/audit';
import {
  createDevicePrincipal,
  createOperatorPrincipal,
  createUserPrincipal,
} from '../auth/principal';
import {
  canManageAll,
  canWriteTasks,
  hasRole,
  normalizeRoles,
} from '../auth/roles';
import {
  buildClearSessionCookie,
  buildSessionCookie,
} from '../auth/session/cookies';
import { createSessionStore } from '../auth/session/sessionStore';
import { createOwnershipRegistry } from '../auth/ownership';

describe('认证身份模型', () => {
  let tempDir = '';

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-auth-model-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('角色矩阵覆盖操作员/管理员/下载者/只读', () => {
    expect(hasRole(['viewer'], 'operator')).toBe(false);
    expect(hasRole(['operator'], 'viewer')).toBe(true);
    expect(canWriteTasks(['viewer'])).toBe(false);
    expect(canWriteTasks(['downloader'])).toBe(true);
    expect(canManageAll(['admin'])).toBe(true);
    expect(normalizeRoles(['admin', 'admin', 'bad'])).toEqual(['admin']);
  });

  it('会话可解析、撤销并按身份清理', () => {
    let now = 1000;
    const store = createSessionStore({
      filePath: path.join(tempDir, 'sessions.json'),
      now: () => now,
    });
    store.load();
    const created = store.create({
      principalId: 'user:a',
      username: 'alice',
      displayName: 'Alice',
      tenantId: 'default',
      roles: ['downloader'],
      provider: 'ldap',
      subject: 'ldap-subject',
      ttlMs: 5000,
      ip: '127.0.0.1',
    });
    expect(store.resolve(created.token)?.username).toBe('alice');
    expect(store.getByToken(created.token)?.id).toBe(created.record.id);
    now = 2000;
    expect(store.revoke(created.record.id)).toBe(true);
    expect(store.resolve(created.token)).toBeNull();

    const second = store.create({
      principalId: 'user:a',
      username: 'alice',
      displayName: 'Alice',
      tenantId: 'default',
      roles: ['downloader'],
      provider: 'ldap',
      subject: 'ldap-subject',
      ttlMs: 5000,
    });
    expect(store.revokeByPrincipal('user:a')).toBe(1);
    expect(store.resolve(second.token)).toBeNull();

    const expiring = store.create({
      principalId: 'user:b',
      username: 'bob',
      displayName: 'Bob',
      tenantId: 'default',
      roles: ['viewer'],
      provider: 'oidc',
      subject: 'oidc-subject',
      ttlMs: 1000,
    });
    now = 4000;
    expect(store.resolve(expiring.token)).toBeNull();
  });

  it('会话 Cookie 带 HttpOnly 与 SameSite，并按配置追加 Secure', () => {
    const cookie = buildSessionCookie('token', {
      name: 'yuna_session',
      secure: true,
      sameSite: 'lax',
      ttlMs: 60000,
    });
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('Max-Age=60');
    const clear = buildClearSessionCookie({
      name: 'yuna_session',
      secure: false,
      sameSite: 'lax',
      ttlMs: 60000,
    });
    expect(clear).toContain('Max-Age=0');
    expect(clear).not.toContain('Secure');
  });

  it('任务归属按用户与租户隔离，未知任务归操作员', () => {
    const registry = createOwnershipRegistry({
      filePath: path.join(tempDir, 'ownership.json'),
    });
    registry.load();
    const alice = createUserPrincipal({
      id: 'user:alice',
      username: 'alice',
      displayName: 'Alice',
      tenantId: 'default',
      roles: ['downloader'],
      provider: 'ldap',
    });
    const bob = createUserPrincipal({
      id: 'user:bob',
      username: 'bob',
      displayName: 'Bob',
      tenantId: 'default',
      roles: ['viewer'],
      provider: 'ldap',
    });
    const operator = createOperatorPrincipal('operator-token');
    registry.claim('aaaaaaaaaaaaaaaa', alice);
    expect(registry.canAccess(alice, 'aaaaaaaaaaaaaaaa')).toBe(true);
    expect(registry.canAccess(bob, 'aaaaaaaaaaaaaaaa')).toBe(false);
    expect(registry.canAccess(bob, 'ffffffffffffffff')).toBe(false);
    expect(registry.canAccess(operator, 'ffffffffffffffff')).toBe(true);
    expect(
      registry.filterAccessible(alice, [
        { gid: 'aaaaaaaaaaaaaaaa' },
        { gid: 'bbbbbbbbbbbbbbbb' },
      ]),
    ).toEqual([{ gid: 'aaaaaaaaaaaaaaaa' }]);
  });

  it('设备身份保持历史完整访问能力但来源独立', () => {
    const device = createDevicePrincipal({
      id: 'device:1',
      name: 'cli',
      tenantId: 'default',
    });
    expect(device.kind).toBe('device');
    expect(device.source).toBe('device-token');
    expect(canManageAll(device.roles)).toBe(false);
    expect(canWriteTasks(device.roles)).toBe(true);
  });

  it('审计写入、脱敏与分页查询', async () => {
    const audit = createAuditLog({
      filePath: path.join(tempDir, 'audit.jsonl'),
      now: (() => {
        let value = 1000;
        return () => {
          value += 1;
          return value;
        };
      })(),
    });
    await audit.append({
      action: 'login.failure',
      outcome: 'failure',
      ip: '10.0.0.1',
      target: 'ldap',
      detail: {
        password: 'p@ss',
        access_token: 'secret-token',
        nested: { clientSecret: 'x', username: 'alice' },
      },
    });
    await audit.append({
      action: 'login.success',
      outcome: 'success',
      principal: {
        id: 'user:alice',
        kind: 'user',
        username: 'alice',
        tenantId: 'default',
      },
      target: 'ldap',
    });
    const all = await audit.query({
      offset: 0,
      limit: 10,
      action: null,
      outcome: null,
      principalId: null,
      from: null,
      to: null,
    });
    expect(all.total).toBe(2);
    const failure = all.entries.find((item) => item.action === 'login.failure');
    expect(failure?.detail.password).toBe('[REDACTED]');
    expect(failure?.detail.access_token).toBe('[REDACTED]');
    expect(
      (failure?.detail.nested as Record<string, unknown>).clientSecret,
    ).toBe('[REDACTED]');
    const filtered = await audit.query({
      offset: 0,
      limit: 10,
      action: 'login.success',
      outcome: 'success',
      principalId: 'user:alice',
      from: null,
      to: null,
    });
    expect(filtered.total).toBe(1);
    const page = await audit.query({
      offset: 1,
      limit: 1,
      action: null,
      outcome: null,
      principalId: null,
      from: null,
      to: null,
    });
    expect(page.entries).toHaveLength(1);
    expect(page.total).toBe(2);
  });
});
