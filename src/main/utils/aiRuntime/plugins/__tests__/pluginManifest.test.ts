/**
 * @jest-environment node
 */
// info pluginManifest 单元测试：omp/pi 双字段回退 + feature 默认集 + 入口解析限制 + extensions 三级展开
// info 每条断言对应蓝本行为（loader.ts L194/L291-L407、directory-resolution.ts 三级展开）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildPluginManifest,
  isModuleFile,
  resolveManifestEntryFiles,
  resolvePluginManifestEntries,
  resolvePluginPaths,
} from '../pluginManifest';

// info 临时插件根
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-manifest-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 写包 package.json */
function writePackageJson(pkgDir: string, pkg: Record<string, unknown>): void {
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify(pkg), 'utf8');
}

describe('P1 omp/pi 双字段解析', () => {
  test('omp 字段优先', () => {
    writePackageJson(path.join(tmpRoot, 'pkg-a'), {
      name: 'pkg-a',
      version: '1.0.0',
      omp: { name: 'from-omp' },
      pi: { name: 'from-pi' },
    });
    const manifest = buildPluginManifest(path.join(tmpRoot, 'pkg-a'));
    expect(manifest).not.toBeNull();
    expect(manifest?.name).toBe('from-omp');
  });

  test('缺失 omp 字段回退读 pi 字段（旧格式包无需迁移可装载）', () => {
    writePackageJson(path.join(tmpRoot, 'pkg-b'), {
      name: 'pkg-b',
      version: '2.1.0',
      pi: { name: 'legacy-pi' },
    });
    const manifest = buildPluginManifest(path.join(tmpRoot, 'pkg-b'));
    expect(manifest).not.toBeNull();
    expect(manifest?.name).toBe('legacy-pi');
    // info version 从 package.json.version 拷贝
    expect(manifest?.version).toBe('2.1.0');
  });

  test('两字段均缺省返回 null（非插件包不误识别）', () => {
    writePackageJson(path.join(tmpRoot, 'pkg-c'), { name: 'pkg-c', version: '0.1.0' });
    expect(buildPluginManifest(path.join(tmpRoot, 'pkg-c'))).toBeNull();
  });

  test('package.json 损坏返回 null（不抛错）', () => {
    const dir = path.join(tmpRoot, 'pkg-d');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{broken', 'utf8');
    expect(buildPluginManifest(dir)).toBeNull();
  });
});

describe('P5 feature 选择（null → default:true 集）', () => {
  test('enabledFeatures 为 null 时取 default:true 的 feature 集合', () => {
    const pluginDir = path.join(tmpRoot, 'feat-a');
    fs.mkdirSync(path.join(pluginDir, 'cmds'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'cmds', 'a.md'), 'cmd a', 'utf8');
    fs.writeFileSync(path.join(pluginDir, 'cmds', 'b.md'), 'cmd b', 'utf8');
    writePackageJson(pluginDir, {
      name: 'feat-a',
      version: '1.0.0',
      omp: {
        features: {
          core: { default: true, commands: ['cmds/a.md'] },
          optional: { default: false, commands: ['cmds/b.md'] },
        },
      },
    });
    const manifest = buildPluginManifest(pluginDir)!;
    const entries = resolvePluginManifestEntries(
      { path: pluginDir, manifest, enabledFeatures: null, enabled: true },
      'commands',
    );
    const filePaths = entries.map((item) => item.resolvedPath);
    expect(filePaths.some((p) => p?.includes('a.md'))).toBe(true);
    expect(filePaths.some((p) => p?.includes('b.md'))).toBe(false);
  });

  test('显式 feature 列表只解析列出的 feature（缺省 feature 被排除）', () => {
    const pluginDir = path.join(tmpRoot, 'feat-b');
    fs.mkdirSync(path.join(pluginDir, 'cmds'), { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'cmds', '1.md'), 'cmd 1', 'utf8');
    fs.writeFileSync(path.join(pluginDir, 'cmds', '2.md'), 'cmd 2', 'utf8');
    writePackageJson(pluginDir, {
      name: 'feat-b',
      version: '1.0.0',
      omp: {
        features: {
          one: { default: true, commands: ['cmds/1.md'] },
          two: { default: false, commands: ['cmds/2.md'] },
        },
      },
    });
    const manifest = buildPluginManifest(pluginDir)!;
    const entries = resolvePluginManifestEntries(
      { path: pluginDir, manifest, enabledFeatures: ['two'], enabled: true },
      'commands',
    );
    const filePaths = entries.map((item) => item.resolvedPath);
    expect(filePaths.some((p) => p?.includes('2.md'))).toBe(true);
    expect(filePaths.some((p) => p?.includes('1.md'))).toBe(false);
  });
});

describe('P6 入口解析限制', () => {
  test('isModuleFile 排除声明文件（.d.ts/.d.mts/.d.cts）', () => {
    expect(isModuleFile('index.ts')).toBe(true);
    expect(isModuleFile('impl.js')).toBe(true);
    expect(isModuleFile('mod.mjs')).toBe(true);
    expect(isModuleFile('worker.cjs')).toBe(true);
    expect(isModuleFile('types.d.ts')).toBe(false);
    expect(isModuleFile('types.d.mts')).toBe(false);
    expect(isModuleFile('types.d.cts')).toBe(false);
    expect(isModuleFile('README.md')).toBe(false);
  });

  test('tools/hooks/commands 目录条目仅接受 direct index（无 index 报缺失）', () => {
    const pluginDir = path.join(tmpRoot, 'direct');
    const toolsDir = path.join(pluginDir, 'tools');
    fs.mkdirSync(toolsDir, { recursive: true });
    // info 目录内只有子文件、无 index，direct 解析应报缺失
    fs.writeFileSync(path.join(toolsDir, 'helper.ts'), 'export {};', 'utf8');
    writePackageJson(pluginDir, { name: 'direct', version: '1.0.0', omp: { tools: 'tools' } });
    const manifest = buildPluginManifest(pluginDir)!;
    const entries = resolvePluginManifestEntries(
      { path: pluginDir, manifest, enabledFeatures: null, enabled: true },
      'tools',
    );
    expect(entries).toEqual([{ entry: 'tools', resolvedPath: null }]);
  });

  test('tools 目录存在 index.ts 时解析为该 index', () => {
    const pluginDir = path.join(tmpRoot, 'direct2');
    const toolsDir = path.join(pluginDir, 'tools');
    fs.mkdirSync(toolsDir, { recursive: true });
    fs.writeFileSync(path.join(toolsDir, 'index.ts'), 'export {};', 'utf8');
    writePackageJson(pluginDir, { name: 'direct2', version: '1.0.0', omp: { tools: 'tools' } });
    const manifest = buildPluginManifest(pluginDir)!;
    const resolved = resolvePluginPaths({
      path: pluginDir,
      manifest,
      enabledFeatures: null,
      enabled: true,
    }, 'tools');
    expect(resolved).toEqual([path.join(toolsDir, 'index.ts')]);
  });

  test('文件条目直接返回（tools: "./tools.ts"）', () => {
    const pluginDir = path.join(tmpRoot, 'fileentry');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'tools.ts'), 'export {};', 'utf8');
    writePackageJson(pluginDir, { name: 'fileentry', version: '1.0.0', omp: { tools: 'tools.ts' } });
    const manifest = buildPluginManifest(pluginDir)!;
    const resolved = resolveManifestEntryFiles(path.join(pluginDir, 'tools.ts'), false);
    expect(resolved).toEqual([path.join(pluginDir, 'tools.ts')]);
    const entries = resolvePluginManifestEntries(
      { path: pluginDir, manifest, enabledFeatures: null, enabled: true },
      'tools',
    );
    expect(entries[0].resolvedPath).toBe(path.join(pluginDir, 'tools.ts'));
  });
});

describe('extensions 目录三级展开（清单声明 → direct index → 一级子扫描）', () => {
  test('一级：包内 package.json omp/pi extensions 声明为准（声明后约定回退失效）', () => {
    const extDir = path.join(tmpRoot, 'ext-declared');
    fs.mkdirSync(path.join(extDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(extDir, 'sub', 'index.ts'), 'export {};', 'utf8');
    // info 声明指向不存在的文件：declared 为真且 files 为空（不被约定回退掩盖）
    writePackageJson(extDir, { name: 'ext', version: '1.0.0', omp: { extensions: ['missing.ts'] } });
    const resolution = resolveManifestEntryFiles(extDir, true);
    expect(resolution).toEqual([]);
  });

  test('二级：无声明时 direct index 兜底', () => {
    const extDir = path.join(tmpRoot, 'ext-index');
    fs.mkdirSync(extDir, { recursive: true });
    fs.writeFileSync(path.join(extDir, 'index.ts'), 'export {};', 'utf8');
    const resolution = resolveManifestEntryFiles(extDir, true);
    expect(resolution).toEqual([path.join(extDir, 'index.ts')]);
  });

  test('三级：无声明无 index 时展开一级子扩展（子目录需 index，散文件按后缀收集）', () => {
    const extDir = path.join(tmpRoot, 'ext-scan');
    const subA = path.join(extDir, 'alpha');
    const subB = path.join(extDir, 'beta');
    fs.mkdirSync(subA, { recursive: true });
    fs.mkdirSync(subB, { recursive: true });
    fs.writeFileSync(path.join(subA, 'index.ts'), 'export {};', 'utf8');
    // info beta 子目录无 index：按蓝本语义不收集（子目录必须有 direct index）
    fs.writeFileSync(path.join(subB, 'tool.ts'), 'export {};', 'utf8');
    fs.writeFileSync(path.join(extDir, 'loose.ts'), 'export {};', 'utf8');
    const resolution = resolveManifestEntryFiles(extDir, true);
    const names = resolution.map((p) => path.basename(p)).sort();
    expect(names).toEqual(['index.ts', 'loose.ts']);
  });

  test('子扩展目录自带 package.json extensions 声明时以声明为准', () => {
    const extDir = path.join(tmpRoot, 'ext-child');
    const subA = path.join(extDir, 'alpha');
    fs.mkdirSync(subA, { recursive: true });
    writePackageJson(subA, { name: 'alpha', version: '1.0.0', omp: { extensions: ['entry.js'] } });
    fs.writeFileSync(path.join(subA, 'entry.js'), 'export {};', 'utf8');
    // info 子目录声明条目生效，兄弟目录约定回退仍按 index/扫描
    const resolution = resolveManifestEntryFiles(extDir, true);
    expect(resolution).toEqual([path.join(subA, 'entry.js')]);
  });

  test('子扩展目录声明指向缺失条目时不被约定回退掩盖', () => {
    const extDir = path.join(tmpRoot, 'ext-child-missing');
    const subA = path.join(extDir, 'alpha');
    fs.mkdirSync(subA, { recursive: true });
    writePackageJson(subA, { name: 'alpha', version: '1.0.0', omp: { extensions: ['ghost.ts'] } });
    expect(resolveManifestEntryFiles(extDir, true)).toEqual([]);
  });
});
