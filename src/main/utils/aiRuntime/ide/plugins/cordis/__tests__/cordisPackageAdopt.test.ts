/**
 * @jest-environment node
 */
// info cordis 插件包（无清单文件）的产品链路识别：
// info 目录扫描 → 清单转换 → 运行态贡献视图，保证官方插件包被当作可安装插件。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isRecognizedPluginDirectorySync } from '../../pluginFs';
import { convertPluginManifest } from '../pluginManifestConvert';
import { readContributionForPluginDir } from '../../pluginRuntimeService';
import { cordisPluginIdFor } from '../cordisPluginId';

/** 临时插件根 */
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-package-adopt-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/**
 * 造一个无清单文件的 cordis 插件包目录
 *
 * @param dirName 目录名
 * @param extra 额外 package.json 字段
 * @returns 插件目录绝对路径
 */
function makeCordisPackage(dirName: string, extra: Record<string, unknown> = {}): string {
  const dir = path.join(root, dirName);
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: '@vendor/dsh-tool-demo',
      version: '0.1.2',
      description: '示例能力插件',
      type: 'module',
      main: 'lib/index.js',
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.2' },
      ...extra,
    }),
    'utf8',
  );
  fs.writeFileSync(path.join(dir, 'lib', 'index.js'), 'export const name = "demo";\n', 'utf8');
  return dir;
}

describe('cordis 插件包的产品链路识别', () => {
  it('目录被识别为插件，转换结果是 dsh-bundle 且入口为 package.json.main', () => {
    const dir = makeCordisPackage('demo');
    expect(isRecognizedPluginDirectorySync(dir)).toBe(true);
    const converted = convertPluginManifest(dir);
    expect(converted.format).toBe('dsh-bundle');
    expect(converted.entryModule).toBe('lib/index.js');
    expect(converted.packageName).toBe('@vendor/dsh-tool-demo');
    expect(converted.version).toBe('0.1.2');
  });

  it('运行态扫描产出该插件的贡献视图（工具由运行时阶段补齐）', () => {
    const dir = makeCordisPackage('demo-view');
    const contribution = readContributionForPluginDir(dir, 'user');
    expect(contribution).not.toBeNull();
    // info 名称缺省取包名（无安装元数据时）
    expect(contribution?.pluginName).toBe('@vendor/dsh-tool-demo');
    expect(contribution?.installDir).toBe(dir);
    expect(contribution?.tools).toEqual([]);
  });

  it('安装元数据里的显示名优先于包名', () => {
    const dir = makeCordisPackage('demo-named');
    fs.writeFileSync(
      path.join(dir, '.yuna-plugin.json'),
      JSON.stringify({ pluginName: '待办工具' }),
      'utf8',
    );
    expect(readContributionForPluginDir(dir, 'user')?.pluginName).toBe('待办工具');
  });

  it('停用的 cordis 插件包不产出贡献', () => {
    const dir = makeCordisPackage('demo-disabled');
    fs.writeFileSync(path.join(dir, '.yuna-plugin.json'), JSON.stringify({ disabled: true }), 'utf8');
    expect(readContributionForPluginDir(dir, 'user')).toBeNull();
  });

  it('插件 id 由安装目录稳定派生（同一目录多次一致）', () => {
    const dir = makeCordisPackage('demo-id');
    expect(cordisPluginIdFor(dir)).toBe(cordisPluginIdFor(dir));
    expect(cordisPluginIdFor(dir)).toMatch(/^cordis-[0-9a-f]{12}$/);
  });
});
