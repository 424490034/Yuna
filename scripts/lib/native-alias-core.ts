// worker staging 原生包替换的纯逻辑：外置参数、兼容别名生成、内置包落盘与自检
// 只承载可测试的文件操作，进程启动与构建流程留在 bundle-ide-tool.mjs

import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** 内置 Rust 原生包名（worker 直接依赖） */
export const INTERNAL_NATIVE_PACKAGE = '@yuna-platform/ide-natives';

/** worker 兼容别名包名（上游引擎按此名导入） */
export const WORKER_NATIVE_PACKAGE = '@oh-my-pi/pi-natives';

/** worker 使用的兼容子路径 */
export const WORKER_SUBPATHS = [
  'vcs',
  'path',
  'desktop',
  'clipboard',
  'file-poll',
  'sqlite-locks',
] as const;

/** 上游以文本方式导入的第三方声明文件子路径 */
export const ALIAS_TEXT_NOTICE = 'THIRD-PARTY-NOTICES.txt';

/** 别名包单条导出声明 */
interface AliasExport {
  types: string;
  import: string;
  default: string;
}

/** 别名包导出映射值（JS 入口为对象，文本资源为字符串） */
type AliasExportValue = AliasExport | string;

/** Bun build 必须外置的原生包参数（内置包与兼容别名同时外置） */
export function resolveWorkerExternalArgs(): string[] {
  return [`--external=${INTERNAL_NATIVE_PACKAGE}`, `--external=${WORKER_NATIVE_PACKAGE}`];
}

/** 生成别名入口文件内容；subpath 缺省时生成根入口 */
export function renderAliasEntry(subpath?: string): string {
  return subpath
    ? `export * from '${INTERNAL_NATIVE_PACKAGE}/${subpath}';\n`
    : `export * from '${INTERNAL_NATIVE_PACKAGE}';\n`;
}

/** 生成别名 package.json 内容，声明根入口与全部 worker 子路径 */
export function renderAliasPackageJson(version: string): string {
  const exportsMap: Record<string, AliasExportValue> = {
    '.': { types: './index.d.ts', import: './index.js', default: './index.js' },
  };
  // 为每个 worker 子路径生成对应入口声明
  for (const subpath of WORKER_SUBPATHS) {
    exportsMap[`./${subpath}`] = {
      types: `./${subpath}.d.ts`,
      import: `./${subpath}.js`,
      default: `./${subpath}.js`,
    };
  }
  // 上游以文本方式导入第三方声明，别名包需原样转发该文件
  exportsMap[`./${ALIAS_TEXT_NOTICE}`] = `./${ALIAS_TEXT_NOTICE}`;
  return `${JSON.stringify(
    {
      name: WORKER_NATIVE_PACKAGE,
      version,
      type: 'module',
      main: './index.js',
      types: './index.d.ts',
      exports: exportsMap,
    },
    null,
    2,
  )}\n`;
}

/** 生成别名包全部文件映射（相对文件名 → 内容） */
export function buildAliasFiles(version: string): Map<string, string> {
  const files = new Map<string, string>();
  files.set('package.json', renderAliasPackageJson(version));
  files.set('index.js', renderAliasEntry());
  files.set('index.d.ts', renderAliasEntry());
  // 逐个生成子路径的运行时与类型入口
  for (const subpath of WORKER_SUBPATHS) {
    files.set(`${subpath}.js`, renderAliasEntry(subpath));
    files.set(`${subpath}.d.ts`, renderAliasEntry(subpath));
  }
  return files;
}

/** 替换 worker natives 的入参 */
export interface ReplaceWorkerNativesInput {
  /** staging 根目录（含 node_modules） */
  stagingDir: string;
  /** 内置 Rust 原生包来源目录（build/ide/vendor/@yuna-platform/ide-natives） */
  vendorNativeDir: string;
  /** 别名包版本；缺省时读取内置包清单 */
  version?: string;
}

/** 读取内置原生包版本；清单缺失或版本非法时抛错 */
function readVendorNativeVersion(vendorNativeDir: string): string {
  const manifestPath = path.join(vendorNativeDir, 'package.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`内置 Rust 原生包清单缺失: ${manifestPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(`内置 Rust 原生包清单损坏: ${manifestPath}`, { cause: error });
  }
  const version =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as { version?: unknown }).version
      : undefined;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version.trim())) {
    throw new Error(`内置 Rust 原生包版本非法: ${String(version)}`);
  }
  return version.trim();
}

/** 删除 staging 中旧 npm 主包与平台 leaf 目录 */
function removeLegacyNpmPackages(scopeDir: string): void {
  if (!existsSync(scopeDir)) return;
  for (const name of readdirSync(scopeDir)) {
    if (name === 'pi-natives' || name.startsWith('pi-natives-')) {
      rmSync(path.join(scopeDir, name), { recursive: true, force: true });
    }
  }
}

/** 把别名包文件写入目标目录（先清空，杜绝旧版本残留） */
function writeAliasPackageDir(aliasDir: string, version: string): void {
  rmSync(aliasDir, { recursive: true, force: true });
  mkdirSync(aliasDir, { recursive: true });
  for (const [name, content] of buildAliasFiles(version)) {
    writeFileSync(path.join(aliasDir, name), content, 'utf8');
  }
}

/** 转发内置包中的第三方声明文本，供上游文本导入使用 */
function writeAliasTextAssets(aliasDir: string, vendorNativeDir: string): void {
  const source = path.join(vendorNativeDir, ALIAS_TEXT_NOTICE);
  const target = path.join(aliasDir, ALIAS_TEXT_NOTICE);
  if (existsSync(source)) {
    cpSync(source, target);
    return;
  }
  // 来源缺失时写入最小声明，避免上游文本导入直接失败
  writeFileSync(target, `${INTERNAL_NATIVE_PACKAGE} third-party notices unavailable.\n`, 'utf8');
}

/** 替换 staging 中的 npm natives：移除旧包、落盘内置包并生成兼容别名 */
export function replaceWorkerNatives(input: ReplaceWorkerNativesInput): void {
  const { stagingDir, vendorNativeDir } = input;
  if (!existsSync(vendorNativeDir)) {
    throw new Error(`内置 Rust 原生包缺失: ${vendorNativeDir}（请先执行 rust 构建）`);
  }
  const version = input.version ?? readVendorNativeVersion(vendorNativeDir);
  const scopeDir = path.join(stagingDir, 'node_modules', '@oh-my-pi');
  removeLegacyNpmPackages(scopeDir);

  const internalTarget = path.join(stagingDir, 'node_modules', ...INTERNAL_NATIVE_PACKAGE.split('/'));
  rmSync(internalTarget, { recursive: true, force: true });
  mkdirSync(path.dirname(internalTarget), { recursive: true });
  cpSync(vendorNativeDir, internalTarget, { recursive: true });

  const aliasDir = path.join(scopeDir, 'pi-natives');
  writeAliasPackageDir(aliasDir, version);
  writeAliasTextAssets(aliasDir, vendorNativeDir);
}

/** 当前平台标签（如 win32-x64） */
function currentPlatformTag(): string {
  return `${process.platform}-${process.arch}`;
}

/** 校验 staging 内置原生包与兼容别名是否完整；缺失或不匹配时抛错 */
export function validateInternalNatives(stagingDir: string): void {
  const internalDir = path.join(stagingDir, 'node_modules', ...INTERNAL_NATIVE_PACKAGE.split('/'));
  const internalManifestPath = path.join(internalDir, 'package.json');
  if (!existsSync(internalManifestPath)) {
    throw new Error(`内置 Rust 原生包未写入 staging: ${internalManifestPath}`);
  }
  const manifest = JSON.parse(readFileSync(internalManifestPath, 'utf8')) as { name?: unknown };
  if (manifest.name !== INTERNAL_NATIVE_PACKAGE) {
    throw new Error(`内置 Rust 原生包名不匹配: ${String(manifest.name)}`);
  }
  const addonPath = path.join(internalDir, 'native', `yuna_natives.${currentPlatformTag()}.node`);
  if (!existsSync(addonPath)) {
    throw new Error(`内置 Rust 原生 addon 缺失: ${addonPath}`);
  }
  const aliasManifestPath = path.join(
    stagingDir,
    'node_modules',
    ...WORKER_NATIVE_PACKAGE.split('/'),
    'package.json',
  );
  if (!existsSync(aliasManifestPath)) {
    throw new Error(`兼容别名包未写入 staging: ${aliasManifestPath}`);
  }
  const aliasManifest = JSON.parse(readFileSync(aliasManifestPath, 'utf8')) as { name?: unknown };
  if (aliasManifest.name !== WORKER_NATIVE_PACKAGE) {
    throw new Error(`兼容别名包名不匹配: ${String(aliasManifest.name)}`);
  }
}
