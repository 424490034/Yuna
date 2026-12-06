// rust/ide 内置源码脱敏校验：扫描文本文件，禁止上游包名、绑定名与品牌标识
// 许可证与第三方声明类文件豁免；命中即输出明细并以退出码 1 失败
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// 扫描根目录（仓库 rust/ide）
const SCAN_ROOT = 'rust/ide';

// 跳过的构建产物与依赖目录
const SKIP_DIRS = new Set(['target', 'dist', '.cache', '.tools', 'node_modules', '.git']);

// 跳过的生成数据缓存相对路径（Git 忽略的模型词表等运行时数据，其中的 omp 是词表 token 而非品牌标识）
const SKIP_RELATIVE_PREFIXES = ['crates/natives/tools/cache/'];

// 参与检查的文本文件扩展名
const TEXT_EXT_RE =
  /\.(rs|toml|bzl|bazel|bazelrc|json|js|mjs|cjs|ts|tsx|md|txt|lock|yaml|yml|sh|zsh|bash|py|h|c|jq|html|patch|hdiff|diff|lark|gen|swift|pm|pl)$/i;

// 许可证与第三方声明类文件（按文件名豁免，不参与脱敏）
// 支持平台前后缀（如 gemini4-NOTICE.txt）；后缀仅限许可证标识与文本扩展名，避免误豁免普通源码
const LEGAL_FILE_RE =
  /^(?:.*[-_.])?(?:licen[cs]e|notice|authors?|copying|patents|unlicense|third[-_]party[-_]notices)(?:[-_.](?:mit|apache|bsd|gpl|lgpl|mpl|isc|cc0|zlib|unlicense|txt|md|rst|html|ctok|hdiffpatch|diffpatch))?$/i;

// 标准 OpenMP 环境变量整名，属于外部契约，不参与品牌脱敏
const STANDARD_OPENMP_ENV_NAMES = [
  'NUM_THREADS',
  'THREAD_LIMIT',
  'DISPLAY_ENV',
  'DYNAMIC',
  'NESTED',
  'MAX_ACTIVE_LEVELS',
  'PROC_BIND',
  'PLACES',
  'STACKSIZE',
  'WAIT_POLICY',
  'SCHEDULE',
  'TEAMS_THREAD_LIMIT',
  'DEFAULT_DEVICE',
  'DEBUG',
];

// 标准 OpenMP 环境变量前缀族（OMP_TARGET_*、OMP_TOOL_*）
const STANDARD_OPENMP_ENV_PREFIXES = ['TARGET_', 'TOOL_'];

// 标准 OpenMP 环境变量匹配片段：整名需完整匹配，前缀族匹配到标识符结束
const STANDARD_OPENMP_ENV_PATTERN = [
  `(?:${[...STANDARD_OPENMP_ENV_NAMES].sort((a, b) => b.length - a.length).join('|')})(?![A-Za-z0-9_])`,
  `(?:${STANDARD_OPENMP_ENV_PREFIXES.join('|')})[A-Za-z0-9_]*`,
].join('|');

// 项目自有 OMP_ 环境变量禁用模式：排除词中 COMP_/SECCOMP_ 与标准 OpenMP 名
const PROJECT_OMP_ENV_TERM = new RegExp(
  `(?<![A-Za-z0-9_])OMP_(?!${STANDARD_OPENMP_ENV_PATTERN})`,
);

// 禁用模式：上游包名、绑定名与品牌标识（整词 omp/OMP 仅匹配独立标识）
const FORBIDDEN = [
  /@oh-my-pi\//,
  /\bpi_natives\b/,
  /\bpi-natives\b/,
  /Stencil Labs/i,
  /omp\.sh/i,
  /__omp/,
  PROJECT_OMP_ENV_TERM,
  /\.omp/,
  /PI_COMPILED/,
  /PI_CODING_AGENT_DIR/,
  /\bomp\b/,
  /\bOMP\b/,
];

// 命中文件列表
const bad = [];

// 已检查文件计数
let checked = 0;

/**
 * 递归检查 rust/ide 源文件
 * @param {string} dir 当前目录
 */
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const file = join(dir, name);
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
    // 生成数据缓存（Git 忽略）不参与品牌脱敏，避免误伤模型词表 token
    const relativeToRoot = relative(SCAN_ROOT, file).split('\\').join('/');
    if (SKIP_RELATIVE_PREFIXES.some((prefix) => relativeToRoot.startsWith(prefix))) continue;
    // 文本文件读取失败时显式失败，避免脱敏门禁静默漏检
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      bad.push(`${relative(process.cwd(), file).split('\\').join('/')}  ← 无法读取（${reason}）`);
      continue;
    }
    checked += 1;
    const hit = FORBIDDEN.find((pattern) => pattern.test(text));
    if (hit) bad.push(`${relative(process.cwd(), file).split('\\').join('/')}  ← 命中 ${hit}`);
  }
}

// 扫描根目录缺失时直接失败，避免门禁静默通过
if (!existsSync(SCAN_ROOT)) {
  console.error(`[check-sanitized] 未找到扫描根目录：${SCAN_ROOT}`);
  process.exit(1);
}

walk(SCAN_ROOT);

// 输出结果
if (bad.length > 0) {
  console.error(`[check-sanitized] 发现 ${bad.length} 处上游标识残留：\n`);
  for (const item of bad) console.error(`  ${item}`);
  console.error('\n请按 docs/rules/omp-rust-sync.md 的命名映射改写为中立表达。');
  process.exit(1);
}

console.log(`[check-sanitized] PASS：已检查 ${checked} 个文件，无上游标识残留。`);
