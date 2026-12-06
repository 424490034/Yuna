import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { writeAliasPackage } from './alias';

/** 随包分发的顶层文件。 */
const PACKAGE_FILES = ['README.md', 'CHANGELOG.md', 'LICENSE', 'THIRD-PARTY-NOTICES.txt'];

/** 复制内部产物的入参。 */
export interface CopyInternalArtifactInput {
  /** 构建产物根目录（如 rust/ide/dist/win32-x64）。 */
  sourceDir: string;
  /** 目标 vendor 根目录（如 build/ide/vendor）。 */
  vendorDir: string;
  /** 目标平台，例如 win32。 */
  platform: string;
  /** 目标架构，例如 x64。 */
  arch: string;
  /** 完整 JS 包装包目录，缺省时由 sourceDir 推导。 */
  packageSourceDir?: string;
}

/** 计算完整 JS 包装包目录。 */
function resolvePackageSourceDir(input: CopyInternalArtifactInput): string {
  return input.packageSourceDir ?? path.resolve(input.sourceDir, '..', '..', 'packages', 'natives');
}

/** 把构建产物与 JS 包装组装成完整的运行时包，写入 vendor 下的 yuna 包与平台 leaf。 */
export function copyInternalArtifact(input: CopyInternalArtifactInput): void {
  const packageSourceDir = resolvePackageSourceDir(input);
  const wrapperNativeDir = path.join(packageSourceDir, 'native');
  const builtNativeDir = path.join(input.sourceDir, '@yuna-platform', 'ide-natives', 'native');
  const addonFilename = `yuna_natives.${input.platform}-${input.arch}.node`;
  const builtAddon = path.join(builtNativeDir, addonFilename);
  // 缺失 addon 时直接失败，避免发布空壳包
  if (!existsSync(builtAddon)) {
    throw new Error(`未找到构建产物 ${builtAddon}，请先执行构建`);
  }

  const coreTarget = path.join(input.vendorDir, '@yuna-platform', 'ide-natives');
  const coreNativeTarget = path.join(coreTarget, 'native');
  mkdirSync(path.dirname(coreTarget), { recursive: true });
  rmSync(coreTarget, { recursive: true, force: true });
  mkdirSync(coreNativeTarget, { recursive: true });

  // 复制完整 JS 包装（index.js、loader-state.js、子路径入口等）
  cpSync(wrapperNativeDir, coreNativeTarget, { recursive: true });
  // 覆盖为本次构建生成的类型声明
  const builtDts = path.join(builtNativeDir, 'index.d.ts');
  if (existsSync(builtDts)) {
    cpSync(builtDts, path.join(coreNativeTarget, 'index.d.ts'));
  }
  // 放入本次构建的原生 addon
  cpSync(builtAddon, path.join(coreNativeTarget, addonFilename));
  // 复制包清单与随包分发的顶层文件
  cpSync(path.join(packageSourceDir, 'package.json'), path.join(coreTarget, 'package.json'));
  for (const file of PACKAGE_FILES) {
    const source = path.join(packageSourceDir, file);
    if (existsSync(source)) {
      cpSync(source, path.join(coreTarget, file));
    }
  }

  // 平台 leaf 有产物才复制，同时清理旧 leaf 避免残留旧 addon
  const leafName = `ide-natives-${input.platform}-${input.arch}`;
  const leafSource = path.join(input.sourceDir, '@yuna-platform', leafName);
  const leafTarget = path.join(input.vendorDir, '@yuna-platform', leafName);
  rmSync(leafTarget, { recursive: true, force: true });
  if (existsSync(leafSource)) {
    cpSync(leafSource, leafTarget, { recursive: true });
  }
}

/** 发布产物的入参。 */
export interface PublishArtifactInput {
  /** 仓库根目录。 */
  root: string;
  /** 目标平台。 */
  platform: NodeJS.Platform;
  /** 目标架构。 */
  arch: string;
}

/** 把当前平台构建产物发布到 build/ide/vendor，并生成 worker 兼容别名。 */
export function publishArtifact(input: PublishArtifactInput): void {
  const sourceDir = path.join(input.root, 'rust', 'ide', 'dist', `${input.platform}-${input.arch}`);
  const vendorDir = path.join(input.root, 'build', 'ide', 'vendor');
  const packageSourceDir = path.join(input.root, 'rust', 'ide', 'packages', 'natives');
  // 读取实际包版本，保证运行时校验一致
  const packageJson = JSON.parse(readFileSync(path.join(packageSourceDir, 'package.json'), 'utf8')) as {
    version: string;
  };
  copyInternalArtifact({
    sourceDir,
    vendorDir,
    platform: input.platform,
    arch: input.arch,
    packageSourceDir,
  });
  writeAliasPackage({ vendorDir, version: packageJson.version });
  console.log(`产物已发布：${path.join(vendorDir, '@yuna-platform', 'ide-natives')}`);
}
