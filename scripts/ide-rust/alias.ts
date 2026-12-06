import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** worker 使用的子路径。 */
export const WORKER_SUBPATHS = ['vcs', 'path', 'desktop', 'clipboard', 'file-poll', 'sqlite-locks'] as const;

/** worker 兼容别名包名。 */
export const ALIAS_PACKAGE_NAME = '@oh-my-pi/pi-natives';

/** 别名包单条导出声明。 */
interface AliasExport {
  types: string;
  import: string;
  default: string;
}

/** 生成别名入口文件。 */
export function renderAliasEntry(subpath?: string): string {
  return subpath
    ? `export * from '@yuna-platform/ide-natives/${subpath}';\n`
    : "export * from '@yuna-platform/ide-natives';\n";
}

/** 生成别名 package.json。 */
export function renderAliasPackageJson(version: string): string {
  const exportsMap: Record<string, AliasExport> = {
    '.': { types: './index.d.ts', import: './index.js', default: './index.js' },
  };
  // 为每个 worker 子路径生成对应入口
  for (const subpath of WORKER_SUBPATHS) {
    exportsMap[`./${subpath}`] = {
      types: `./${subpath}.d.ts`,
      import: `./${subpath}.js`,
      default: `./${subpath}.js`,
    };
  }
  return (
    JSON.stringify(
      {
        name: ALIAS_PACKAGE_NAME,
        version,
        type: 'module',
        main: './index.js',
        types: './index.d.ts',
        exports: exportsMap,
      },
      null,
      2,
    ) + '\n'
  );
}

/** 写别名包的入参。 */
export interface WriteAliasPackageInput {
  /** vendor 根目录（如 build/ide/vendor）。 */
  vendorDir: string;
  /** 别名包版本，取自实际 natives 包。 */
  version: string;
}

/** 清理旧 npm natives 主包与平台 leaf 目录，再写出 worker 别名包。 */
export function writeAliasPackage(input: WriteAliasPackageInput): void {
  const scopeDir = path.join(input.vendorDir, '@oh-my-pi');
  removeLegacyNpmPackages(scopeDir);
  const aliasDir = path.join(scopeDir, 'pi-natives');
  mkdirSync(aliasDir, { recursive: true });
  // 写入清单与根入口
  writeFileSync(path.join(aliasDir, 'package.json'), renderAliasPackageJson(input.version), 'utf8');
  writeFileSync(path.join(aliasDir, 'index.js'), renderAliasEntry(), 'utf8');
  writeFileSync(path.join(aliasDir, 'index.d.ts'), renderAliasEntry(), 'utf8');
  // 为全部子路径写出运行时与类型入口
  for (const subpath of WORKER_SUBPATHS) {
    const entry = renderAliasEntry(subpath);
    writeFileSync(path.join(aliasDir, `${subpath}.js`), entry, 'utf8');
    writeFileSync(path.join(aliasDir, `${subpath}.d.ts`), entry, 'utf8');
  }
}

/** 删除 vendor 中旧的 npm natives 主包与平台 leaf 目录。 */
function removeLegacyNpmPackages(scopeDir: string): void {
  if (!existsSync(scopeDir)) return;
  for (const name of readdirSync(scopeDir)) {
    if (name === 'pi-natives' || name.startsWith('pi-natives-')) {
      rmSync(path.join(scopeDir, name), { recursive: true, force: true });
    }
  }
}
