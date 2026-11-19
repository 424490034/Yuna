/**
 * OVNFS 工作区后端选择测试
 *
 * 覆盖默认 worktree、显式启用、不可用回退与双后端不可用。
 */
import { selectOvnfsWorkspaceBackend } from '../ovnfsWorkspaceBackendCore';

describe('ovnfsWorkspaceBackendCore', () => {
  it('默认策略保持 worktree 且 OVNFS 关闭', () => {
    const selection = selectOvnfsWorkspaceBackend({ ovnfsAvailable: true });
    expect(selection.ok).toBe(true);
    expect(selection.backend).toBe('worktree');
    expect(selection.reason).toBe('ovnfs_disabled');
    expect(selection.fallback).toBe(false);
  });

  it('显式启用且 OVNFS 可用时选择 OVNFS', () => {
    const selection = selectOvnfsWorkspaceBackend({
      policy: { enabled: true, allowedRoots: ['D:\\workspace'] },
      ovnfsAvailable: true,
    });
    expect(selection).toMatchObject({
      ok: true,
      backend: 'ovnfs',
      reason: 'ovnfs_enabled',
      fallback: false,
    });
  });

  it('显式启用但 OVNFS 不可用时显式回退 worktree', () => {
    const selection = selectOvnfsWorkspaceBackend({
      policy: { enabled: true, allowedRoots: ['D:\\workspace'] },
      ovnfsAvailable: false,
    });
    expect(selection.ok).toBe(true);
    expect(selection.backend).toBe('worktree');
    expect(selection.reason).toBe('ovnfs_unavailable');
    expect(selection.fallback).toBe(true);
    expect(selection.message).toContain('回退');
  });

  it('非布尔启用值不会开启 OVNFS', () => {
    const selection = selectOvnfsWorkspaceBackend({
      policy: { enabled: 'yes', allowedRoots: ['D:\\workspace'] },
      ovnfsAvailable: true,
    });
    expect(selection.backend).toBe('worktree');
    expect(selection.reason).toBe('ovnfs_disabled');
  });

  it('两个后端都不可用时报告无可用后端', () => {
    const selection = selectOvnfsWorkspaceBackend({
      policy: { enabled: true, allowedRoots: ['D:\\workspace'] },
      ovnfsAvailable: false,
      worktreeAvailable: false,
    });
    expect(selection.ok).toBe(false);
    expect(selection.backend).toBe('worktree');
    expect(selection.reason).toBe('no_backend');
    expect(selection.fallback).toBe(false);
  });
});
