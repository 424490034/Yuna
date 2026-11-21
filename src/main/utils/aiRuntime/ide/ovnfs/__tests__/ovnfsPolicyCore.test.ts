/**
 * OVNFS 访问策略核心测试
 *
 * 覆盖默认关闭、显式启停、允许根、读写权限、大小上限、网络拒绝与 worktree 回退。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createVirtualMount, type OvnfsVirtualMount } from '../ovnfsPathCore';
import {
  DEFAULT_OVNFS_MAX_FILE_SIZE_BYTES,
  decideOvnfsIsolation,
  judgeOvnfsAccess,
  normalizeOvnfsPolicy,
} from '../ovnfsPolicyCore';

describe('ovnfsPolicyCore', () => {
  let workspaceRoot: string;
  let mount: OvnfsVirtualMount;

  beforeEach(async () => {
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ovnfs-policy-'));
    await fs.mkdir(path.join(workspaceRoot, 'allowed'), { recursive: true });
    await fs.mkdir(path.join(workspaceRoot, 'other'), { recursive: true });
    mount = createVirtualMount({ workspaceRoot, virtualRoot: '/workspace' });
  });

  afterEach(async () => {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  });

  it('默认关闭、只读且拒绝网络', () => {
    const policy = normalizeOvnfsPolicy();
    expect(policy.enabled).toBe(false);
    expect(policy.accessMode).toBe('read');
    expect(policy.allowNetwork).toBe(false);
    expect(policy.maxFileSizeBytes).toBe(DEFAULT_OVNFS_MAX_FILE_SIZE_BYTES);
  });

  it('默认策略下访问被拒绝且后端保持 worktree', () => {
    const policy = normalizeOvnfsPolicy();
    const decision = judgeOvnfsAccess({
      policy,
      request: { mount, virtualPath: '/workspace/allowed/a.ts', access: 'read' },
    });
    expect(decision.ok).toBe(false);
    expect(decision.code).toBe('disabled');
    expect(decideOvnfsIsolation({ policy, ovnfsAvailable: true })).toEqual({
      ok: true,
      backend: 'worktree',
      reason: 'ovnfs_disabled',
    });
  });

  it('显式开启后选择 OVNFS，关闭后回到 worktree', () => {
    const enabled = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot] });
    const disabled = normalizeOvnfsPolicy({ enabled: false, allowedRoots: [workspaceRoot] });
    expect(decideOvnfsIsolation({ policy: enabled, ovnfsAvailable: true }).backend).toBe('ovnfs');
    expect(decideOvnfsIsolation({ policy: disabled, ovnfsAvailable: true })).toEqual({
      ok: true,
      backend: 'worktree',
      reason: 'ovnfs_disabled',
    });
  });

  it('允许根之外的虚拟路径被拒绝', () => {
    const policy = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [path.join(workspaceRoot, 'allowed')] });
    const inside = judgeOvnfsAccess({
      policy,
      request: { mount, virtualPath: '/workspace/allowed/a.ts', access: 'read' },
    });
    const outside = judgeOvnfsAccess({
      policy,
      request: { mount, virtualPath: '/workspace/other/a.ts', access: 'read' },
    });
    expect(inside.ok).toBe(true);
    expect(outside.ok).toBe(false);
    expect(outside.code).toBe('root_escape');
  });

  it('路径穿越在策略层被拒绝', () => {
    const policy = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot] });
    const decision = judgeOvnfsAccess({
      policy,
      request: { mount, virtualPath: '/workspace/../escape.txt', access: 'read' },
    });
    expect(decision.ok).toBe(false);
    expect(decision.code).toBe('path_rejected');
    expect(decision.pathCode).toBe('outside_root');
  });

  it('只读策略拒绝写入，写策略允许写入', () => {
    const readOnly = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot] });
    const writable = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot], accessMode: 'write' });
    const denied = judgeOvnfsAccess({
      policy: readOnly,
      request: { mount, virtualPath: '/workspace/allowed/a.ts', access: 'write' },
    });
    const allowed = judgeOvnfsAccess({
      policy: writable,
      request: { mount, virtualPath: '/workspace/allowed/a.ts', access: 'write' },
    });
    expect(denied.code).toBe('write_denied');
    expect(allowed.ok).toBe(true);
  });

  it('超过文件大小上限被拒绝', () => {
    const policy = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot], maxFileSizeBytes: 4 });
    const decision = judgeOvnfsAccess({
      policy,
      request: { mount, virtualPath: '/workspace/allowed/a.ts', access: 'read', sizeBytes: 5 },
    });
    expect(decision.ok).toBe(false);
    expect(decision.code).toBe('file_too_large');
  });

  it('默认拒绝网络访问', () => {
    const policy = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot] });
    const decision = judgeOvnfsAccess({
      policy,
      request: { mount, virtualPath: '/workspace/allowed/a.ts', access: 'read', requiresNetwork: true },
    });
    expect(decision.ok).toBe(false);
    expect(decision.code).toBe('network_denied');
  });

  it('OVNFS 不可用时回退 worktree，两者都不可用时报告无后端', () => {
    const policy = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot] });
    expect(decideOvnfsIsolation({ policy, ovnfsAvailable: false })).toEqual({
      ok: true,
      backend: 'worktree',
      reason: 'ovnfs_unavailable',
    });
    expect(decideOvnfsIsolation({ policy, ovnfsAvailable: false, worktreeAvailable: false })).toEqual({
      ok: false,
      backend: 'worktree',
      reason: 'no_backend',
    });
  });
});
