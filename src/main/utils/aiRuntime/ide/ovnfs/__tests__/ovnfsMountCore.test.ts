/**
 * OVNFS 虚拟挂载状态模型测试
 *
 * 仅验证状态流转，不触发任何真实挂载。
 */
import os from 'node:os';
import path from 'node:path';
import { normalizeOvnfsPolicy } from '../ovnfsPolicyCore';
import { createOvnfsMountRegistry, OVNFS_MOUNT_LIMITATION } from '../ovnfsMountCore';

describe('ovnfsMountCore', () => {
  const workspaceRoot = path.join(os.tmpdir(), 'ovnfs-mount-ws');
  const policy = normalizeOvnfsPolicy({ enabled: true, allowedRoots: [workspaceRoot] });

  it('初始状态为未挂载并说明限制', () => {
    const registry = createOvnfsMountRegistry();
    const status = registry.status();
    expect(status.ok).toBe(true);
    expect(status.state).toBe('unmounted');
    expect(status.limitation).toBe(OVNFS_MOUNT_LIMITATION);
  });

  it('记录挂载后可查询完整状态', () => {
    const registry = createOvnfsMountRegistry();
    const mounted = registry.mount({ mountId: 'm1', workspaceRoot, virtualRoot: '/workspace', policy });
    expect(mounted.ok).toBe(true);
    expect(mounted.state).toBe('mounted');
    expect(mounted.mountId).toBe('m1');
    expect(mounted.workspaceRoot).toBe(path.resolve(workspaceRoot));
    expect(mounted.virtualRoot).toBe('/workspace');
    expect(mounted.mountedAt).toBeTruthy();
    expect(registry.status().mountId).toBe('m1');
  });

  it('重复挂载被拒绝且保留原挂载', () => {
    const registry = createOvnfsMountRegistry();
    registry.mount({ mountId: 'm1', workspaceRoot, virtualRoot: '/workspace', policy });
    const duplicate = registry.mount({ mountId: 'm2', workspaceRoot, virtualRoot: '/other', policy });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.state).toBe('mounted');
    expect(duplicate.reason).toBe('已存在挂载，请先卸载');
    expect(registry.status().mountId).toBe('m1');
  });

  it('标识不匹配的卸载被拒绝，匹配后恢复到未挂载', () => {
    const registry = createOvnfsMountRegistry();
    registry.mount({ mountId: 'm1', workspaceRoot, virtualRoot: '/workspace', policy });
    const mismatch = registry.unmount('other');
    expect(mismatch.ok).toBe(false);
    expect(mismatch.state).toBe('mounted');
    const removed = registry.unmount('m1');
    expect(removed.ok).toBe(true);
    expect(removed.state).toBe('unmounted');
    expect(registry.status().state).toBe('unmounted');
  });

  it('非法虚拟根与非法工作区根均无法挂载', () => {
    const registry = createOvnfsMountRegistry();
    const badVirtual = registry.mount({ mountId: 'm1', workspaceRoot, virtualRoot: 'workspace', policy });
    const badRoot = registry.mount({ mountId: 'm1', workspaceRoot: 'relative/path', virtualRoot: '/workspace', policy });
    expect(badVirtual.ok).toBe(false);
    expect(badVirtual.state).toBe('unmounted');
    expect(badRoot.ok).toBe(false);
    expect(badRoot.reason).toBe('工作区根目录必须是绝对路径');
  });
});
