import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderAliasEntry, renderAliasPackageJson, WORKER_SUBPATHS, writeAliasPackage } from '../ide-rust/alias';
import { copyInternalArtifact } from '../ide-rust/artifact';

/** 构造 yuna 包的 package.json 文本。 */
function buildYunaPackageJson(version: string): string {
  const exportsMap: Record<string, { types: string; import: string; default: string }> = {
    '.': { types: './native/index.d.ts', import: './native/index.js', default: './native/index.js' },
  };
  // 为子路径补齐导出，模拟真实运行时包
  for (const subpath of WORKER_SUBPATHS) {
    exportsMap[`./${subpath}`] = {
      types: `./native/${subpath}.d.ts`,
      import: `./native/${subpath}.js`,
      default: `./native/${subpath}.js`,
    };
  }
  return (
    JSON.stringify(
      {
        name: '@yuna-platform/ide-natives',
        version,
        type: 'module',
        main: './native/index.js',
        types: './native/index.d.ts',
        exports: exportsMap,
      },
      null,
      2,
    ) + '\n'
  );
}

/** 在 vendor 中写入一个最小 yuna 包。 */
function writeFakeYunaPackage(vendorDir: string, version: string): string {
  const yunaDir = path.join(vendorDir, '@yuna-platform', 'ide-natives');
  const nativeDir = path.join(yunaDir, 'native');
  mkdirSync(nativeDir, { recursive: true });
  writeFileSync(path.join(yunaDir, 'package.json'), buildYunaPackageJson(version), 'utf8');
  writeFileSync(path.join(nativeDir, 'index.js'), 'export const root = true;\n', 'utf8');
  writeFileSync(path.join(nativeDir, 'index.d.ts'), 'export declare const root: true;\n', 'utf8');
  // 写出全部子路径入口
  for (const subpath of WORKER_SUBPATHS) {
    writeFileSync(path.join(nativeDir, `${subpath}.js`), `export const ${subpath} = true;\n`, 'utf8');
    writeFileSync(path.join(nativeDir, `${subpath}.d.ts`), `export declare const ${subpath}: true;\n`, 'utf8');
  }
  return yunaDir;
}

describe('ide rust worker alias', () => {
  it('renders root and subpath exports', () => {
    expect(renderAliasEntry()).toContain("export * from '@yuna-platform/ide-natives';");
    expect(renderAliasEntry('vcs')).toContain("export * from '@yuna-platform/ide-natives/vcs';");
  });

  it('renders package exports for worker subpaths', () => {
    const pkg = JSON.parse(renderAliasPackageJson('19.4.1')) as {
      name: string;
      version: string;
      exports: Record<string, { import: string }>;
    };
    expect(pkg.name).toBe('@oh-my-pi/pi-natives');
    expect(pkg.exports['./vcs'].import).toBe('./vcs.js');
    expect(pkg.version).toBe('19.4.1');
  });

  describe('writeAliasPackage', () => {
    let tempRoot: string;
    let vendorDir: string;

    beforeEach(() => {
      tempRoot = mkdtempSync(path.join(os.tmpdir(), 'ide-rust-alias-'));
      assertTempRootGuard(tempRoot);
      // vendor 目录按 node_modules 布局创建，便于真实解析裸模块
      vendorDir = path.join(tempRoot, 'node_modules');
      mkdirSync(vendorDir, { recursive: true });
    });

    afterEach(() => {
      rmSync(tempRoot, { recursive: true, force: true });
    });

    it('removes legacy npm dirs and resolves root and vcs to the yuna package', () => {
      const yunaDir = writeFakeYunaPackage(vendorDir, '19.4.1');
      // 预置旧 npm 主包与平台 leaf 目录
      const legacyRoot = path.join(vendorDir, '@oh-my-pi', 'pi-natives');
      const legacyLeaf = path.join(vendorDir, '@oh-my-pi', 'pi-natives-win32-x64');
      mkdirSync(legacyRoot, { recursive: true });
      mkdirSync(legacyLeaf, { recursive: true });
      writeFileSync(path.join(legacyRoot, 'package.json'), '{"name":"@oh-my-pi/pi-natives"}\n', 'utf8');
      writeFileSync(path.join(legacyRoot, 'old-marker.txt'), 'legacy', 'utf8');
      writeFileSync(path.join(legacyLeaf, 'package.json'), '{"name":"@oh-my-pi/pi-natives-win32-x64"}\n', 'utf8');

      writeAliasPackage({ vendorDir, version: '19.4.1' });

      // 旧主包内容被清空后由别名包替换，旧平台 leaf 目录直接移除
      expect(existsSync(path.join(legacyRoot, 'old-marker.txt'))).toBe(false);
      expect(existsSync(legacyLeaf)).toBe(false);
      const aliasManifest = JSON.parse(readFileSync(path.join(legacyRoot, 'package.json'), 'utf8')) as { name: string };
      expect(aliasManifest.name).toBe('@oh-my-pi/pi-natives');

      // 在独立 Node 子进程中做真实解析，避免 Jest 模块图干扰
      const resolved = resolveInChildProcess(path.join(vendorDir, '@oh-my-pi', 'pi-natives', 'index.js'));
      const aliasRoot = resolved['@oh-my-pi/pi-natives'];
      const aliasVcs = resolved['@oh-my-pi/pi-natives/vcs'];
      // 别名根与 /vcs 入口应分别指向自身文件
      expect(path.basename(aliasRoot)).toBe('index.js');
      expect(path.basename(aliasVcs)).toBe('vcs.js');
      expect(readFileSync(aliasRoot, 'utf8')).toContain("export * from '@yuna-platform/ide-natives';");
      expect(readFileSync(aliasVcs, 'utf8')).toContain("export * from '@yuna-platform/ide-natives/vcs';");

      // 别名入口引用的裸模块必须解析回 yuna 包
      const yunaRoot = resolved['@yuna-platform/ide-natives'];
      const yunaVcs = resolved['@yuna-platform/ide-natives/vcs'];
      expect(path.relative(yunaDir, yunaRoot).startsWith('..')).toBe(false);
      expect(path.relative(yunaDir, yunaVcs).startsWith('..')).toBe(false);
      expect(path.basename(yunaRoot)).toBe('index.js');
      expect(path.basename(yunaVcs)).toBe('vcs.js');
    });
  });

  describe('copyInternalArtifact', () => {
    let tempRoot: string;

    beforeEach(() => {
      tempRoot = mkdtempSync(path.join(os.tmpdir(), 'ide-rust-artifact-'));
      assertTempRootGuard(tempRoot);
    });

    afterEach(() => {
      rmSync(tempRoot, { recursive: true, force: true });
    });

    it('assembles the complete runtime package from the wrapper and built addon', () => {
      const sourceDir = path.join(tempRoot, 'rust', 'ide', 'dist', 'win32-x64');
      const builtNativeDir = path.join(sourceDir, '@yuna-platform', 'ide-natives', 'native');
      mkdirSync(builtNativeDir, { recursive: true });
      writeFileSync(path.join(builtNativeDir, 'yuna_natives.win32-x64.node'), 'fake-addon', 'utf8');
      writeFileSync(path.join(builtNativeDir, 'index.d.ts'), 'export declare const built: true;\n', 'utf8');

      const packageSourceDir = path.join(tempRoot, 'rust', 'ide', 'packages', 'natives');
      const wrapperNativeDir = path.join(packageSourceDir, 'native');
      mkdirSync(wrapperNativeDir, { recursive: true });
      writeFileSync(
        path.join(packageSourceDir, 'package.json'),
        JSON.stringify({ name: '@yuna-platform/ide-natives', version: '19.4.1', main: './native/index.js' }),
        'utf8',
      );
      writeFileSync(path.join(wrapperNativeDir, 'index.js'), 'export const wrapper = true;\n', 'utf8');
      writeFileSync(path.join(wrapperNativeDir, 'loader-state.js'), 'export const loader = true;\n', 'utf8');
      writeFileSync(path.join(wrapperNativeDir, 'index.d.ts'), 'export declare const wrapper: true;\n', 'utf8');
      writeFileSync(path.join(packageSourceDir, 'README.md'), '# wrapper\n', 'utf8');

      const vendorDir = path.join(tempRoot, 'build', 'ide', 'vendor');
      copyInternalArtifact({ sourceDir, vendorDir, platform: 'win32', arch: 'x64', packageSourceDir });

      const coreTarget = path.join(vendorDir, '@yuna-platform', 'ide-natives');
      const coreNativeTarget = path.join(coreTarget, 'native');
      const manifest = JSON.parse(readFileSync(path.join(coreTarget, 'package.json'), 'utf8')) as { name: string };
      // 清单与 JS 包装都必须进入运行时包
      expect(manifest.name).toBe('@yuna-platform/ide-natives');
      expect(readFileSync(path.join(coreNativeTarget, 'index.js'), 'utf8')).toContain('wrapper');
      expect(existsSync(path.join(coreNativeTarget, 'loader-state.js'))).toBe(true);
      expect(existsSync(path.join(coreTarget, 'README.md'))).toBe(true);
      // addon 与构建生成的类型声明必须覆盖写入
      expect(readFileSync(path.join(coreNativeTarget, 'yuna_natives.win32-x64.node'), 'utf8')).toBe('fake-addon');
      expect(readFileSync(path.join(coreNativeTarget, 'index.d.ts'), 'utf8')).toContain('built');
      // 源产物保持不动
      expect(existsSync(path.join(builtNativeDir, 'yuna_natives.win32-x64.node'))).toBe(true);
    });

    it('copies the platform leaf when the build emitted one', () => {
      const sourceDir = path.join(tempRoot, 'rust', 'ide', 'dist', 'win32-x64');
      const builtNativeDir = path.join(sourceDir, '@yuna-platform', 'ide-natives', 'native');
      mkdirSync(builtNativeDir, { recursive: true });
      writeFileSync(path.join(builtNativeDir, 'yuna_natives.win32-x64.node'), 'fake-addon', 'utf8');
      const leafSource = path.join(sourceDir, '@yuna-platform', 'ide-natives-win32-x64');
      mkdirSync(leafSource, { recursive: true });
      writeFileSync(path.join(leafSource, 'package.json'), '{"name":"leaf"}', 'utf8');

      const packageSourceDir = path.join(tempRoot, 'rust', 'ide', 'packages', 'natives');
      mkdirSync(path.join(packageSourceDir, 'native'), { recursive: true });
      writeFileSync(path.join(packageSourceDir, 'package.json'), '{"name":"core"}', 'utf8');

      const vendorDir = path.join(tempRoot, 'build', 'ide', 'vendor');
      copyInternalArtifact({ sourceDir, vendorDir, platform: 'win32', arch: 'x64', packageSourceDir });

      const leafTarget = path.join(vendorDir, '@yuna-platform', 'ide-natives-win32-x64');
      expect(readFileSync(path.join(leafTarget, 'package.json'), 'utf8')).toBe('{"name":"leaf"}');
    });
  });
});

/** 在独立 Node 子进程中按真实模块解析规则求值裸模块路径。 */
function resolveInChildProcess(fromFile: string): Record<string, string> {
  const script = [
    "const { createRequire } = require('node:module');",
    'const req = createRequire(process.argv[1]);',
    "const requests = ['@oh-my-pi/pi-natives','@oh-my-pi/pi-natives/vcs','@yuna-platform/ide-natives','@yuna-platform/ide-natives/vcs'];",
    'const out = {};',
    'for (const request of requests) out[request] = req.resolve(request);',
    'process.stdout.write(JSON.stringify(out));',
  ].join('');
  const result = spawnSync(process.execPath, ['-e', script, fromFile], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`子进程解析失败：${result.stderr || result.stdout}`);
  }
  return JSON.parse(result.stdout) as Record<string, string>;
}

/** 断言临时目录确实位于系统临时目录下，避免误删。 */
function assertTempRootGuard(tempRoot: string): void {
  const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(tempRoot));
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`临时目录越界：${tempRoot}`);
  }
}
