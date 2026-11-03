// info 文件系统路径安全校验单测：盘符根目录前缀判定与目录逃逸拦截

import path from 'node:path';
import { validatePath } from '../pathSafety';

/** 当前工作目录所在盘符/文件系统根（Windows 为 D:\，POSIX 为 /） */
const volumeRoot = path.parse(process.cwd()).root;

describe('validatePath', () => {
  it('accepts a nested path under the volume root (root trailing separator)', async () => {
    // info 回归：根目录带尾部分隔符时曾拼成 d:// 导致前缀判定恒失败
    const resolved = await validatePath(process.cwd(), [volumeRoot]);
    expect(path.isAbsolute(resolved)).toBe(true);
  });

  it('accepts a nested path under a non-root allowed directory', async () => {
    const nested = path.join(process.cwd(), 'src');
    const resolved = await validatePath(nested, [process.cwd()]);
    expect(resolved.toLowerCase()).toContain(path.basename(process.cwd()).toLowerCase());
  });

  it('rejects a path outside every allowed root', async () => {
    const outside = path.join(volumeRoot, '__path_safety_probe_outside__');
    await expect(validatePath(outside, [path.join(volumeRoot, '__path_safety_probe_root__')])).rejects.toThrow(
      '访问被拒绝',
    );
  });

  it('rejects relative paths', async () => {
    await expect(validatePath('src/index.ts', [process.cwd()])).rejects.toThrow('必须提供绝对路径');
  });

  it('rejects when no allowed roots configured', async () => {
    await expect(validatePath(process.cwd(), [])).rejects.toThrow('未配置允许访问的目录');
  });
});
