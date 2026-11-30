import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  isPathWithinRoot,
  relativePathWithinNormalizedRoot,
  relativePathWithinRoot,
  resolveWithinRoot,
} from '../pathContainmentCore';

// 创建临时根目录并统一为真实路径，避免大小写或短路径影响比较
function createRoot(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'path-containment-')));
}

// 安全删除临时根目录，失败不影响断言
function removeRoot(root: string): void {
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch {
    // 删除失败不影响断言
  }
}

describe('pathContainmentCore', () => {
  it('两点开头的子项在根内，父目录与兄弟节点在根外', () => {
    const root = path.resolve('containment-root');
    expect(relativePathWithinNormalizedRoot(root, path.join(root, '..hidden', 'file'))).toBe(
      path.join('..hidden', 'file'),
    );
    expect(relativePathWithinNormalizedRoot(root, root)).toBe('');
    expect(relativePathWithinNormalizedRoot(root, path.dirname(root))).toBeNull();
    expect(relativePathWithinNormalizedRoot(root, path.join(root, '..', 'sibling'))).toBeNull();
  });

  it('判断根内根外并识别两点开头的子目录', () => {
    const root = createRoot();
    try {
      expect(relativePathWithinRoot(root, path.join(root, '..hidden'))).toBe('..hidden');
      expect(isPathWithinRoot(root, path.join(root, '..hidden', 'file'))).toBe(true);
      expect(isPathWithinRoot(root, root)).toBe(true);
      expect(isPathWithinRoot(root, path.dirname(root))).toBe(false);
      expect(isPathWithinRoot(root, path.join(root, '..', 'outside'))).toBe(false);
    } finally {
      removeRoot(root);
    }
  });

  it('拼接已存在的根内路径并拒绝越界拼接', () => {
    const root = createRoot();
    try {
      const target = path.join(root, 'nested', 'file.txt');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, 'x');
      expect(resolveWithinRoot(root, 'nested/file.txt')).toBe(target);
      expect(() => resolveWithinRoot(root, '../escape.txt')).toThrow('路径超出允许的根目录');
      expect(() => resolveWithinRoot(root, target)).not.toThrow();
    } finally {
      removeRoot(root);
    }
  });

  it('拒绝指向根外目标的符号链接', () => {
    const root = createRoot();
    const outside = createRoot();
    try {
      const target = path.join(outside, 'secret.txt');
      fs.writeFileSync(target, 'secret');
      const link = path.join(root, 'link.txt');
      try {
        fs.symlinkSync(target, link, 'file');
      } catch {
        // Windows 未开启开发者模式时无法创建符号链接，跳过该断言
        return;
      }
      expect(isPathWithinRoot(root, link)).toBe(false);
      expect(relativePathWithinRoot(root, link)).toBeNull();
      expect(() => resolveWithinRoot(root, 'link.txt')).toThrow('路径超出允许的根目录');
    } finally {
      removeRoot(root);
      removeRoot(outside);
    }
  });
});
