/**
 * pluginRegistryReferenceCore 测试 — 卸载前跨项目 registry 引用保护
 *
 * 覆盖：无其他引用可删除、被其他 registry 引用则保留、
 * 任一 registry 不可读则保留（宁可泄漏缓存也不破坏项目安装）、路径大小写归一。
 */
import path from 'node:path';

import { resolveUninstallDeletion } from '../pluginRegistryReferenceCore';

/** 构造 registry 快照 */
function snapshot(root: string, dirs: string[], unreadable = false) {
  return { root, dirs, unreadable };
}

describe('resolveUninstallDeletion 卸载删除判定', () => {
  const target = path.resolve('D:/ws/.yuna/plugins/demo');

  it('仅自身 registry 记录时可删除', () => {
    expect(
      resolveUninstallDeletion({
        installDir: target,
        snapshots: [snapshot('D:/ws/.yuna/plugins', [path.resolve('D:/ws/.yuna/plugins/other')])],
      }),
    ).toEqual({ delete: true });
  });

  it('被其他项目 registry 引用时保留', () => {
    expect(
      resolveUninstallDeletion({
        installDir: target,
        snapshots: [
          snapshot('D:/other/.yuna/plugins', []),
          snapshot('D:/shared', [target]),
        ],
      }),
    ).toEqual({ delete: false, reason: 'referenced-by-other-registry' });
  });

  it('任一 registry 不可读时保留全部待删目录', () => {
    expect(
      resolveUninstallDeletion({
        installDir: target,
        snapshots: [snapshot('D:/broken', [], true)],
      }),
    ).toEqual({ delete: false, reason: 'registry-unreadable' });
  });

  it('Windows 路径大小写差异视为同一目录', () => {
    const snapshots = [snapshot('D:/shared', [target.toUpperCase()])];
    const result = resolveUninstallDeletion({ installDir: target, snapshots });
    if (process.platform === 'win32') {
      expect(result).toEqual({ delete: false, reason: 'referenced-by-other-registry' });
    } else {
      expect(result).toEqual({ delete: true });
    }
  });
});
