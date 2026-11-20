/**
 * CL6 检查器真实路径扩展单测：
 * 项目内便携二进制优先于 PATH；javac 逐文件源码参数注入。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { discoverCleanseCatalog } from '../checkersCore';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建临时项目目录 */
async function createProject(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cleanse-portable-'));
  tempDirs.push(dir);
  return dir;
}

/** 写文件并确保父目录存在 */
async function writeFile(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, 'utf8');
}

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('项目内便携二进制', () => {
  it('优先命中 .cleanse/bin 下的 Rust 检查器', async () => {
    const root = await createProject();
    await writeFile(path.join(root, 'Cargo.toml'), '[package]\nname="demo"\n');
    const portable = path.join(root, '.cleanse', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
    await writeFile(portable, '');
    const result = await discoverCleanseCatalog(root, { probeBinaries: async () => new Map() });
    const clippy = result.checkers.find((item) => item.id.startsWith('rust:clippy:'));
    expect(clippy).toBeDefined();
    expect(clippy?.binary).toBe(portable);
    expect(clippy?.args).toContain('clippy');
  });

  it('javac 逐文件源码参数进入发现与验证命令', async () => {
    const root = await createProject();
    await writeFile(path.join(root, 'src', 'App.java'), 'class App {}');
    const portable = path.join(root, 'tools', 'cleanse-bin', process.platform === 'win32' ? 'javac.exe' : 'javac');
    await writeFile(portable, '');
    const result = await discoverCleanseCatalog(root, { probeBinaries: async () => new Map() });
    const javac = result.checkers.find((item) => item.id.startsWith('jvm:javac:'));
    expect(javac).toBeDefined();
    expect(javac?.root).toBe('src');
    expect(javac?.args).toEqual(['-Xlint:all', '-d', '.cleanse-out', 'App.java']);
    expect(javac?.verifyArgs).toEqual(['-Xlint:all', '-d', '.cleanse-out', 'App.java']);
  });
});
