import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { readPluginPackage } from '../packageReader';
import { normalizeEntryPath } from '../security';

/** 合法清单 */
const manifest = {
  apiVersion: 2,
  id: 'example.package',
  name: '包测试',
  version: '1.0.0',
  hooks: ['beforeCreate'],
  permissions: ['log'],
  config: [],
  rules: [
    {
      id: 'mirror',
      type: 'filenameTemplate',
      template: '{name}.{ext}',
    },
  ],
};

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-dpkg-'));

describe('external plugin package reader', () => {
  it('从目录读取插件并计算摘要', async () => {
    const root = await createTempDir();
    const source = path.join(root, 'source');
    await fsp.mkdir(source, { recursive: true });
    await fsp.writeFile(
      path.join(source, 'plugin.json'),
      JSON.stringify(manifest),
      'utf8',
    );
    await fsp.writeFile(path.join(source, 'README.md'), 'hello', 'utf8');

    const pkg = await readPluginPackage({
      sourcePath: source,
      stagingRoot: path.join(root, 'staging'),
    });

    expect(pkg.manifest.id).toBe('example.package');
    expect(pkg.sourceType).toBe('directory');
    expect(pkg.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(pkg.fileCount).toBe(2);
    await fsp.access(path.join(pkg.stagingDir, 'plugin.json'));
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('解压单层根目录的插件压缩包', async () => {
    const root = await createTempDir();
    const archivePath = path.join(root, 'plugin.zip');
    const zip = new JSZip();
    zip.file('pkg/plugin.json', JSON.stringify(manifest));
    zip.file('pkg/README.md', 'hello');
    await fsp.writeFile(
      archivePath,
      await zip.generateAsync({ type: 'nodebuffer' }),
    );

    const pkg = await readPluginPackage({
      sourcePath: archivePath,
      stagingRoot: path.join(root, 'staging'),
    });

    expect(pkg.sourceType).toBe('zip');
    await fsp.access(path.join(pkg.stagingDir, 'plugin.json'));
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('拒绝路径穿越并清理暂存目录', async () => {
    const root = await createTempDir();
    const archivePath = path.join(root, 'evil.zip');
    const zip = new JSZip();
    zip.file('plugin.json', JSON.stringify(manifest));
    zip.file('../evil.txt', 'evil');
    await fsp.writeFile(
      archivePath,
      await zip.generateAsync({ type: 'nodebuffer' }),
    );

    await expect(
      readPluginPackage({
        sourcePath: archivePath,
        stagingRoot: path.join(root, 'staging'),
      }),
    ).rejects.toThrow(/路径穿越|invalid relative path/);
    await expect(fsp.access(path.join(root, 'evil.txt'))).rejects.toThrow();
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('规范化包内路径并拦截越界写法', () => {
    expect(normalizeEntryPath('pkg\\plugin.json')).toBe('pkg/plugin.json');
    expect(() => normalizeEntryPath('../evil.txt')).toThrow('路径穿越');
    expect(() => normalizeEntryPath('..\\evil.txt')).toThrow('路径穿越');
    expect(() => normalizeEntryPath('C:/evil.txt')).toThrow('绝对路径');
    expect(() => normalizeEntryPath('/etc/passwd')).toThrow('绝对路径');
  });

  it('拒绝条目数量超过限制的压缩包', async () => {
    const root = await createTempDir();
    const archivePath = path.join(root, 'many.zip');
    const zip = new JSZip();
    zip.file('plugin.json', JSON.stringify(manifest));
    for (let index = 0; index < 260; index += 1) {
      zip.file(`assets/${index}.txt`, 'x');
    }
    await fsp.writeFile(
      archivePath,
      await zip.generateAsync({ type: 'nodebuffer' }),
    );

    await expect(
      readPluginPackage({
        sourcePath: archivePath,
        stagingRoot: path.join(root, 'staging'),
      }),
    ).rejects.toThrow('文件数量');
    await fsp.rm(root, { recursive: true, force: true });
  });
});
