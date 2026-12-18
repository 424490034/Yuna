/**
 * @jest-environment node
 */
// info pluginManifestConvert 单元测试：三种源格式识别与统一元数据转换。
// info 断言重点：originFields 保留原始声明（可重转）、不改写依赖、坏输入报错可读。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convertPluginManifest } from '../pluginManifestConvert';

// info 临时插件根（每用例独立子目录，避免互相污染）
let root: string;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-manifest-convert-'));
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/**
 * 在临时根下创建一个带内容的插件目录
 *
 * @param dirName 目录名
 * @param files 相对文件路径 → 内容
 * @returns 插件目录绝对路径
 */
function makePluginDir(dirName: string, files: Record<string, string>): string {
  const dir = path.join(root, dirName);
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }
  return dir;
}

describe('pluginManifestConvert 源格式识别', () => {
  it('识别 dsh.bundle 声明并优先取本包自身入口（main / exports "."）', () => {
    const dir = makePluginDir('dsh-bundle-plugin', {
      'package.json': JSON.stringify({
        name: 'dsh-hello-plugin',
        version: '0.1.0',
        type: 'module',
        main: 'index.js',
        dsh: { bundle: { patch: './cordis.patch.yml' } },
      }),
      'cordis.patch.yml': '- insert:\n    - id: hello\n      name: dsh-hello-plugin\n',
    });
    const converted = convertPluginManifest(dir);
    expect(converted.format).toBe('dsh-bundle');
    expect(converted.packageName).toBe('dsh-hello-plugin');
    // info 优先取本包 package.json 的自身入口（patch 首行常为依赖子行）
    expect(converted.entryModule).toBe('index.js');
    // info origin 保留原始 dsh 声明，便于升级重转
    expect(converted.originFields.dsh).toEqual({ bundle: { patch: './cordis.patch.yml' } });
  });

  it('dsh.bundle 自身 exports "." 优先于 main，嵌套条件取 default/import 等入口', () => {
    const dir = makePluginDir('dsh-orb-shape', {
      'package.json': JSON.stringify({
        name: 'dsh-orb',
        version: '0.3.4',
        main: 'lib/index.js',
        exports: {
          '.': { types: './lib/index.d.ts', default: './lib/index.js' },
          './client': './lib/client.js',
          './computer-use': './lib/computer-use.js',
        },
        dsh: { bundle: { patch: './cordis.patch.yml' } },
      }),
      'cordis.patch.yml':
        '- insert:\n    - id: preset-computer-use\n      name: "@deepseek-ai/dsh-agent-preset"\n    - id: ui-settings-orb\n      name: dsh-orb\n',
    });
    const converted = convertPluginManifest(dir);
    expect(converted.entryModule).toBe('./lib/index.js');
  });

  it('dsh.bundle 无自身入口时回退 patch 首个 insert 行 name', () => {
    const dir = makePluginDir('dsh-bundle-patch-fallback', {
      'package.json': JSON.stringify({
        name: 'dsh-patch-fallback',
        dsh: { bundle: { patch: './cordis.patch.yml' } },
      }),
      'cordis.patch.yml': '- insert:\n    - id: first\n      name: dsh-patch-fallback\n',
    });
    const converted = convertPluginManifest(dir);
    expect(converted.entryModule).toBe('dsh-patch-fallback');
  });

  it('识别 .claude-plugin 清单并标记为 claude-plugin 格式', () => {
    const dir = makePluginDir('claude-plugin', {
      '.claude-plugin/plugin.json': JSON.stringify({ name: 'claude-demo', version: '1.0.0' }),
      'skills/demo/SKILL.md': '---\nname: demo\n---\n正文',
    });
    const converted = convertPluginManifest(dir);
    expect(converted.format).toBe('claude-plugin');
    expect(converted.packageName).toBe('claude-demo');
    expect(converted.contributions.skillsDir).toBe(path.join(dir, 'skills'));
  });

  it('识别纯 skills 资源包（无清单，仅 skills/<slug>/SKILL.md）', () => {
    const dir = makePluginDir('skills-only', {
      'skills/alpha/SKILL.md': '---\nname: alpha\n---\n正文',
      'skills/beta/SKILL.md': '---\nname: beta\n---\n正文',
    });
    const converted = convertPluginManifest(dir);
    expect(converted.format).toBe('skills-only');
    expect(converted.entryModule).toBeNull();
    expect(converted.contributions.skillsDir).toBe(path.join(dir, 'skills'));
  });

  it('无法识别任何格式时抛出可读错误', () => {
    const dir = makePluginDir('unknown-plugin', { 'readme.md': '# nothing here' });
    expect(() => convertPluginManifest(dir)).toThrow(/无法识别插件格式/);
  });

  it('dsh.bundle 指向的 patch 文件缺失时抛出可读错误', () => {
    const dir = makePluginDir('broken-dsh-plugin', {
      'package.json': JSON.stringify({ name: 'broken', dsh: { bundle: { patch: './missing.yml' } } }),
    });
    expect(() => convertPluginManifest(dir)).toThrow(/cordis\.patch\.yml|cordis\.patch|patch/i);
  });

  it('识别无 bundle 清单的 cordis 插件包（声明 cordis 对等依赖 + main）', () => {
    const dir = makePluginDir('cordis-plugin', {
      'package.json': JSON.stringify({
        name: '@vendor/dsh-tool-demo',
        version: '0.1.2',
        type: 'module',
        main: 'lib/index.js',
        peerDependencies: { '@deepseek-ai/cordis': '^4.0.2', zod: '^4.0.0' },
      }),
    });
    const converted = convertPluginManifest(dir);
    expect(converted.format).toBe('dsh-bundle');
    expect(converted.entryModule).toBe('lib/index.js');
    expect(converted.originFields.main).toBe('lib/index.js');
  });

  it('cordis 插件包缺少 main 时不按代码入口识别', () => {
    const dir = makePluginDir('cordis-plugin-no-main', {
      'package.json': JSON.stringify({
        name: 'no-main',
        peerDependencies: { '@deepseek-ai/cordis': '^4.0.2' },
      }),
      'skills/x/SKILL.md': '---\nname: x\n---\n正文',
    });
    const converted = convertPluginManifest(dir);
    expect(converted.format).toBe('skills-only');
    expect(converted.entryModule).toBeNull();
  });

  it('转换不修改源 package.json（依赖声明保持原样）', () => {
    const pkg = {
      name: 'untouched',
      version: '1.0.0',
      dependencies: { '@deepseek-ai/cordis': '4.0.2' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    };
    const dir = makePluginDir('untouched-plugin', {
      'package.json': JSON.stringify(pkg),
      'cordis.patch.yml': '- insert:\n    - id: x\n      name: untouched\n',
    });
    convertPluginManifest(dir);
    // info 源文件必须字节级不变（不改写依赖是硬约束）
    const after = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    expect(after).toEqual(pkg);
  });
});
