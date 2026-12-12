import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { applyRename, sanitizeMetadata } from './rename-map';

/** 上游源码根目录，可通过命令行参数覆盖。 */
const sourceRoot = path.resolve(process.argv[2] ?? 'D:/code/oh-my-pi');

/** 目标目录，固定为工作区内的 rust/ide。 */
const targetRoot = path.resolve('rust/ide');

/** 需要导入的顶层条目，仅复制清单内路径。 */
const entries = [
  'LICENSE',
  'Cargo.toml',
  'Cargo.lock',
  'rust-toolchain.toml',
  'rustfmt.toml',
  'BUILD.bazel',
  'MODULE.bazel',
  'MODULE.bazel.lock',
  '.bazelrc',
  'bazel',
  'crates',
  'packages/natives',
  'scripts/host-detect.ts',
  'scripts/stamp-native-version.ts',
  'scripts/bazel-natives.ts',
];

/** 必须原样保留的许可证与声明文件名。 */
const keepRawNames = new Set(['LICENSE', 'THIRD_PARTY_NOTICES.md', 'THIRD-PARTY-NOTICES.txt']);

/** 已知二进制扩展名，内容检测之外的双保险。 */
const binaryExt = new Set([
  '.zst',
  '.gz',
  '.zip',
  '.bin',
  '.wasm',
  '.node',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.pdf',
  '.zwc',
  '.hdiff',
  '.so',
  '.dylib',
  '.dll',
  '.a',
  '.rlib',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
]);

/** 跳过的目录名，避免复制构建产物与依赖。 */
const skipDirs = new Set(['target', 'node_modules', '.git']);

/** 判断是否属于许可证或第三方声明文件，法律文本需原样保留。 */
function isLegalFile(name: string): boolean {
  if (keepRawNames.has(name)) return true;
  return /(?:^|[._-])(?:licen[cs]es?|notices?|copying|unlicense|patents?|authors)(?:[._-]|$)/i.test(name);
}

/** 按内容判断是否为二进制文件，避免误改压缩或媒体数据。 */
function isBinaryFile(name: string, data: Buffer): boolean {
  if (binaryExt.has(path.extname(name).toLowerCase())) return true;
  const limit = Math.min(data.length, 8192);
  for (let index = 0; index < limit; index += 1) {
    if (data[index] === 0) return true;
  }
  return false;
}

/** 递归复制并按文本/二进制分流处理。 */
function copyEntry(relative: string): void {
  const source = path.join(sourceRoot, relative);
  const target = path.join(targetRoot, relative);
  if (!existsSync(source)) return;
  if (statSync(source).isDirectory()) {
    mkdirSync(target, { recursive: true });
    for (const name of readdirSync(source)) {
      if (skipDirs.has(name)) continue;
      copyEntry(path.join(relative, name));
    }
    return;
  }
  mkdirSync(path.dirname(target), { recursive: true });
  const name = path.basename(source);
  const data = readFileSync(source);
  if (isLegalFile(name) || isBinaryFile(name, data)) {
    writeFileSync(target, data);
    return;
  }
  // 先重命名再清洗元数据，避免作用域名在重命名前被清空。
  writeFileSync(target, sanitizeMetadata(applyRename(data.toString('utf8'))), 'utf8');
}

/** 修正版本戳 magic 长度常量，使其与重命名后的 magic 字面量一致。 */
function fixVersionStampMagicLen(libRsPath: string): void {
  if (!existsSync(libRsPath)) return;
  const source = readFileSync(libRsPath, 'utf8');
  // 匹配重命名后的 magic 字面量（含冒号），据此校正长度常量
  const magicMatch = source.match(/b"([A-Z_]*VERSION_STAMP):"/);
  if (!magicMatch) return;
  const magicLen = magicMatch[1].length + 1;
  const fixed = source.replace(
    /(const VERSION_STAMP_MAGIC_LEN:\s*usize\s*=\s*)\d+(;)/,
    `$1${magicLen}$2`,
  );
  if (fixed !== source) writeFileSync(libRsPath, fixed, 'utf8');
}

mkdirSync(targetRoot, { recursive: true });
for (const entry of entries) copyEntry(entry);
fixVersionStampMagicLen(path.join(targetRoot, 'crates', 'natives', 'src', 'lib.rs'));
