/**
 * CoW 克隆探测与目录复制测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { copyTreeWithReflink, platformCloneBackend, probeCloneSupport } from '../cloneBackend';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe('cloneBackend', () => {
  it('按平台返回候选后端', () => {
    expect(platformCloneBackend('darwin')).toBe('apfs');
    expect(platformCloneBackend('linux')).toBe('linux-reflink');
    expect(platformCloneBackend('win32')).toBe('windows-block-clone');
    expect(platformCloneBackend('freebsd')).toBeUndefined();
  });

  it('探测返回明确结论，不伪造支持', async () => {
    const dir = await tempDir('cow-probe-');
    try {
      const result = await probeCloneSupport(dir);
      expect(typeof result.ok).toBe('boolean');
      expect(result.message.length).toBeGreaterThan(0);
      if (result.ok) expect(result.backend).toBeDefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('复制真实目录树并标明是否降级', async () => {
    const source = await tempDir('cow-src-');
    const parent = await tempDir('cow-dst-');
    const dest = path.join(parent, 'copy');
    try {
      await fs.mkdir(path.join(source, 'nested'), { recursive: true });
      await fs.writeFile(path.join(source, 'a.txt'), 'alpha', 'utf8');
      await fs.writeFile(path.join(source, 'nested', 'b.txt'), 'beta', 'utf8');
      const result = await copyTreeWithReflink({ sourceRoot: source, destRoot: dest });
      expect(result.ok).toBe(true);
      expect(result.files).toBe(2);
      expect(await fs.readFile(path.join(dest, 'a.txt'), 'utf8')).toBe('alpha');
      expect(await fs.readFile(path.join(dest, 'nested', 'b.txt'), 'utf8')).toBe('beta');
      if (result.degraded) {
        expect(result.backend).toBe('rcopy');
        expect(result.reason).toBeDefined();
      } else {
        expect(result.backend).not.toBe('rcopy');
      }
    } finally {
      await fs.rm(source, { recursive: true, force: true });
      await fs.rm(parent, { recursive: true, force: true });
    }
  });

  it('按跳过判定排除目录', async () => {
    const source = await tempDir('cow-skip-src-');
    const parent = await tempDir('cow-skip-dst-');
    const dest = path.join(parent, 'copy');
    try {
      await fs.mkdir(path.join(source, 'node_modules'), { recursive: true });
      await fs.writeFile(path.join(source, 'node_modules', 'x.js'), 'x', 'utf8');
      await fs.writeFile(path.join(source, 'keep.txt'), 'keep', 'utf8');
      const result = await copyTreeWithReflink({
        sourceRoot: source,
        destRoot: dest,
        skip: (relative) => relative === 'node_modules',
      });
      expect(result.ok).toBe(true);
      expect(await fs.readFile(path.join(dest, 'keep.txt'), 'utf8')).toBe('keep');
      await expect(fs.access(path.join(dest, 'node_modules'))).rejects.toBeDefined();
    } finally {
      await fs.rm(source, { recursive: true, force: true });
      await fs.rm(parent, { recursive: true, force: true });
    }
  });

  it('拒绝复制到源目录内部，避免递归自复制', async () => {
    const source = await tempDir('cow-self-');
    try {
      await fs.writeFile(path.join(source, 'a.txt'), 'a', 'utf8');
      const result = await copyTreeWithReflink({
        sourceRoot: source,
        destRoot: path.join(source, 'inside'),
      });
      expect(result.ok).toBe(false);
      expect(result.reason).toContain('位于源目录内');
    } finally {
      await fs.rm(source, { recursive: true, force: true });
    }
  });

  it('源目录缺失时明确失败', async () => {
    const parent = await tempDir('cow-missing-');
    try {
      const result = await copyTreeWithReflink({
        sourceRoot: path.join(parent, 'absent'),
        destRoot: path.join(parent, 'copy'),
      });
      expect(result.ok).toBe(false);
      expect(result.reason).toBeDefined();
    } finally {
      await fs.rm(parent, { recursive: true, force: true });
    }
  });

  it('支持含空格的 Windows 风格路径', async () => {
    const source = await tempDir('cow space src-');
    const parent = await tempDir('cow space dst-');
    const dest = path.join(parent, 'target dir');
    try {
      await fs.writeFile(path.join(source, 'a b.txt'), 'space', 'utf8');
      const result = await copyTreeWithReflink({ sourceRoot: source, destRoot: dest });
      expect(result.ok).toBe(true);
      expect(await fs.readFile(path.join(dest, 'a b.txt'), 'utf8')).toBe('space');
    } finally {
      await fs.rm(source, { recursive: true, force: true });
      await fs.rm(parent, { recursive: true, force: true });
    }
  });
});
