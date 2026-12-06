// 一次性脱敏脚本：对 rust/ide 现存文本文件原地应用重命名与元数据清洗
// 不从上游客源重新拷贝，保留既有构建修复；许可证、notices 与生成数据缓存不参与改写
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { applyRename, sanitizeMetadata } from './rename-map';

// 扫描根目录（默认仓库 rust/ide，可由命令行覆盖）
const SCAN_ROOT = path.resolve(process.argv[2] ?? 'rust/ide');

// 跳过的构建产物、依赖与生成数据缓存目录
const SKIP_DIRS = new Set(['target', 'dist', '.cache', '.tools', 'node_modules', '.git']);

// 跳过的生成数据缓存相对路径（Git 忽略的模型词表等运行时数据，改写会破坏词表）
const SKIP_RELATIVE_PREFIXES = ['crates/natives/tools/cache/', 'crates/natives/tools/cache'];

// 参与改写的文本文件扩展名
const TEXT_EXT_RE =
  /\.(rs|toml|bzl|bazel|bazelrc|json|js|mjs|cjs|ts|tsx|md|txt|lock|yaml|yml|sh|zsh|bash|py|h|c|jq|html|patch|hdiff|diff|lark|gen|swift|pm|pl)$/i;

// 许可证与第三方声明类文件（按文件名豁免，原样保留法律文本）
const LEGAL_FILE_RE =
  /^(?:.*[-_.])?(?:licen[cs]e|notice|authors?|copying|patents|unlicense|third[-_]party[-_]notices)(?:[-_.](?:mit|apache|bsd|gpl|lgpl|mpl|isc|cc0|zlib|unlicense|txt|md|rst|html|ctok|hdiffpatch|diffpatch))?$/i;

// 已改写文件计数
let changed = 0;

// 已检查文件计数
let checked = 0;

/** 判断相对路径是否位于生成数据缓存前缀内。 */
function isGeneratedData(relativePath: string): boolean {
  const normalized = relativePath.split(path.sep).join('/');
  return SKIP_RELATIVE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

/** 递归处理文本文件。 */
function walk(dir: string): void {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const file = path.join(dir, name);
    let stat;
    try {
      stat = lstatSync(file);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      walk(file);
      continue;
    }
    if (!stat.isFile()) continue;
    if (LEGAL_FILE_RE.test(name) || !TEXT_EXT_RE.test(name)) continue;
    if (isGeneratedData(path.relative(SCAN_ROOT, file))) continue;
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      // 读取失败的文本文件由脱敏门禁单独报错，这里保持原样
      continue;
    }
    checked += 1;
    const next = sanitizeMetadata(applyRename(text));
    if (next !== text) {
      writeFileSync(file, next, 'utf8');
      changed += 1;
    }
  }
}

// 扫描根目录缺失时直接失败，避免脚本静默空跑
if (!existsSync(SCAN_ROOT)) {
  console.error(`[resanitize] 未找到扫描根目录：${SCAN_ROOT}`);
  process.exit(1);
}

walk(SCAN_ROOT);
console.log(`[resanitize] 完成：检查 ${checked} 个文件，改写 ${changed} 个文件。`);
