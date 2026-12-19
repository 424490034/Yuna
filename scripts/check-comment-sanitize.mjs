// 注释溯源脱敏校验：扫描 src/** 内的注释，禁止参考项目名称与溯源表述
// 配套规则见 AGENTS.md「代码组织」注释溯源禁令条目；命中即输出明细并退出码 1
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, resolve, sep } from 'node:path';

// 扫描根目录（仓库 src/）
const SCAN_ROOT = resolve(process.cwd(), 'src');

// 允许的文件扩展名（源码 + 样式 + 文档）
const ALLOWED_EXT = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.cpp',
  '.h',
  '.css',
  '.scss',
  '.less',
  '.md',
  '.mdx',
]);

// 跳过的目录名（构建产物与依赖）
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', '.git']);

// 路径豁免名单（子串匹配，仅限确证的误伤场景；新增需在此登记理由）
const PATH_EXEMPTS = [];

// 通用禁用模式：项目名引用与溯源表述
const BANNED_PATTERNS = [
  // cherry 项目引用：覆盖 cherry-studio / cherry.bin / Cherry 编辑器 等；排除 git cherry-pick 与内部 CherryIn
  { re: /cherry(?![-_]?pick|in)/i, label: 'cherry 项目引用' },
  // ClawX 项目引用（仅注释，功能性标识符如 clawx-openai-image 出现在代码行不受影响）
  { re: /clawx/i, label: 'ClawX 项目引用' },
  // 移植/照搬类溯源表述
  { re: /(同步自|移植自|摘自|照搬)/, label: '移植类溯源表述' },
  // 对齐/参照类溯源表述
  { re: /(基准参照|参照|对标|对齐)/, label: '对齐参照类溯源表述' },
  // 原版/参考实现类溯源表述
  { re: /(原版|参考实现|参考自)/, label: '原版参考类溯源表述' },
  // 悬浮球项目引用（揭示语音实现来源，违反开源脱敏）
  { re: /悬浮球/, label: '悬浮球项目引用' },
  // 同源/同款类比溯源表述（HTTP same-origin 等技术语义改用「same-origin」表述）
  { re: /(同源|同款)/, label: '同源同款类比表述' },
];

// Async 特判：作为英文单词（Async mutex 等）放行，仅拦截与中文邻接或同行含溯源词的项目引用
const ASYNC_WORD_RE = /\bAsync\b/;
const ASYNC_CJK_ADJACENT_RE = /[\u4e00-\u9fff]\s*Async|Async\s*[\u4e00-\u9fff]/;
const PROVENANCE_HINT_RE = /(同步自|移植自|摘自|照搬|基准参照|参照|对标|对齐|原版|参考实现|参考自|沿用|基准)/;

// 递归收集文件（同步遍历，src 规模有限）
const collectFiles = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    let stat;
    try {
      stat = statSync(full);
    } catch (_e) {
      continue;
    }
    if (stat.isDirectory()) {
      if (!SKIP_DIRS.has(name)) collectFiles(full, out);
      continue;
    }
    const dot = name.lastIndexOf('.');
    if (dot < 0) continue;
    if (ALLOWED_EXT.has(name.slice(dot))) out.push(full);
  }
  return out;
};

// 提取单行注释内容；返回 { text, inBlock }，text 为空表示该行无注释
const extractComment = (line, inBlock) => {
  const trimmed = line.trim();
  if (inBlock) {
    const end = line.indexOf('*/');
    if (end >= 0) return { text: line.slice(0, end), inBlock: false };
    return { text: line, inBlock: true };
  }
  if (!trimmed) return { text: '', inBlock: false };
  const blockStart = line.indexOf('/*');
  if (blockStart >= 0) {
    const blockEnd = line.indexOf('*/', blockStart + 2);
    if (blockEnd >= 0) return { text: line.slice(blockStart + 2, blockEnd), inBlock: false };
    return { text: line.slice(blockStart + 2), inBlock: true };
  }
  // 整行注释
  if (trimmed.startsWith('//')) return { text: line, inBlock: false };
  // 行尾注释：要求 // 前是行首或空白，规避 http:// 等协议写法
  const inline = /(^|\s)\/\/(?!\/)/.exec(line);
  if (inline) return { text: line.slice(inline.index + inline[0].length), inBlock: false };
  return { text: '', inBlock: false };
};

// 去掉块注释行的星号前缀
const stripStar = (text) => text.replace(/^\s*\*+\s?/, '');

// 收集 git 变更文件：已跟踪修改（相对 HEAD）+ 未跟踪新文件，归一为正斜杠
function collectGitChanged() {
  const tracked = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMR', 'HEAD'])
    .toString()
    .split('\n');
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'])
    .toString()
    .split('\n');
  return new Set(
    [...tracked, ...untracked]
      .map((item) => item.trim().replace(/\\/g, '/'))
      .filter(Boolean),
  );
}

// 主流程（可选参数：仅检查指定路径前缀，如 `node scripts/check-comment-sanitize.mjs src/shared`）
// --changed：增量模式，直接由 git 变更集拼装文件列表（不 walk 全树，pre-commit 用）
const argv = process.argv.slice(2);
const changedMode = argv.includes('--changed');
const pathArg = argv.find((item) => !item.startsWith('--'));
const argFilter = pathArg ? resolve(process.cwd(), pathArg) : null;
let files;
if (changedMode) {
  // 增量模式：变更集 → 存在性与扩展名校验 → 直接成为待检列表
  const rootDir = process.cwd();
  files = [...collectGitChanged()]
    // 仅保留 src 扫描根内的变更，避免对全仓文件做无谓 stat
    .filter((rel) => rel.startsWith('src/'))
    .map((rel) => resolve(rootDir, rel))
    .filter((abs) => {
      // 路径前缀过滤与磁盘存在性校验（重命名旧路径/删除文件直接跳过）
      if (argFilter && !abs.startsWith(argFilter)) return false;
      let stat;
      try {
        stat = statSync(abs);
      } catch (_e) {
        return false;
      }
      if (!stat.isFile()) return false;
      const name = abs.slice(abs.lastIndexOf(sep) + 1);
      const dot = name.lastIndexOf('.');
      return dot >= 0 && ALLOWED_EXT.has(name.slice(dot));
    });
} else {
  // 全量模式：walk 扫描根树（pre-push / CI 兜底）
  files = collectFiles(SCAN_ROOT).filter((f) => !argFilter || f.startsWith(argFilter));
}
const violations = [];
let checkedFiles = 0;

for (const file of files) {
  const rel = relative(process.cwd(), file).split(sep).join('/');
  if (PATH_EXEMPTS.some((frag) => rel.includes(frag))) continue;
  let content;
  try {
    content = readFileSync(file, 'utf8');
  } catch (_e) {
    continue;
  }
  checkedFiles += 1;
  const isDoc = /\.(md|mdx)$/.test(file);
  const lines = content.split(/\r?\n/);
  let inBlock = false;
  lines.forEach((line, idx) => {
    let commentText;
    if (isDoc) {
      commentText = line;
    } else {
      const extracted = extractComment(line, inBlock);
      inBlock = extracted.inBlock;
      commentText = extracted.text;
    }
    if (!commentText) return;
    const clean = stripStar(commentText);
    for (const { re, label } of BANNED_PATTERNS) {
      if (re.test(clean)) {
        violations.push({ rel, line: idx + 1, label, text: clean.trim().slice(0, 120) });
        return;
      }
    }
    if (ASYNC_WORD_RE.test(clean) && (ASYNC_CJK_ADJACENT_RE.test(clean) || PROVENANCE_HINT_RE.test(clean))) {
      violations.push({ rel, line: idx + 1, label: 'Async 项目引用', text: clean.trim().slice(0, 120) });
    }
  });
}

// 输出结果
if (violations.length) {
  console.error(`[check-comment-sanitize] 发现 ${violations.length} 处注释溯源违规：\n`);
  for (const v of violations) {
    console.error(`  ${v.rel}:${v.line} [${v.label}] ${v.text}`);
  }
  console.error(
    `\n共 ${violations.length} 处违规，涉及 ${new Set(violations.map((v) => v.rel)).size} 个文件。` +
      '请改写为仅描述本仓库行为本身的注释（规则见 AGENTS.md 注释溯源禁令）。',
  );
  process.exit(1);
}

console.log(`[check-comment-sanitize] PASS：已检查 ${checkedFiles} 个文件，无注释溯源违规。`);
