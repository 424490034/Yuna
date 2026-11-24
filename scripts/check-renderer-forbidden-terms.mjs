/**
 * renderer 内部引擎标识校验
 *
 * 禁止渲染层源码和用户可见文案出现 OMP / Omp / Oh My Pi 等内部引擎标识。
 * 说明：内部包名和实现代号不得作为产品展示字段泄漏到 UI。
 *
 * 用法：
 *   node scripts/check-renderer-forbidden-terms.mjs
 *   node scripts/check-renderer-forbidden-terms.mjs --changed
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** 项目根目录 */
const ROOT = resolve(process.cwd());

/** 扫描根目录 */
const SCAN_ROOT = join(ROOT, 'src', 'renderer');

/** 扫描的文件扩展名 */
const ALLOWED_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.html', '.json']);

/** 跳过的目录 */
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', '.git']);

/** 禁止出现的内部标识 */
const FORBIDDEN_PATTERNS = [
  { re: /\bOMP\b/, label: 'OMP 品牌词' },
  { re: /Omp(?=[A-Z])/, label: 'OMP 标识符' },
  { re: /\bOmp\b/, label: 'OMP 标识符' },
  { re: /\bompProvider\b/, label: 'OMP 标识符' },
  { re: /\bsyncOmp\b/, label: 'OMP 标识符' },
  { re: /omp-provider/, label: 'OMP 路由/标识' },
  { re: /oh-my-pi/i, label: '内部引擎包名' },
  { re: /Oh My Pi/i, label: '内部引擎名' },
];

/**
 * 递归收集文件
 * @param {string} dir 目录
 * @param {string[]} out 结果
 * @returns {string[]} 文件列表
 */
function collectFiles(dir, out = []) {
  if (!statExists(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      if (!SKIP_DIRS.has(name)) collectFiles(full, out);
      continue;
    }
    const dot = name.lastIndexOf('.');
    if (dot >= 0 && ALLOWED_EXT.has(name.slice(dot))) {
      out.push(full);
    }
  }
  return out;
}

/**
 * 判断路径是否存在
 * @param {string} target 路径
 * @returns {boolean} 是否存在
 */
function statExists(target) {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 读取 git 变更文件
 * @returns {string[]} 变更文件绝对路径
 */
function collectChangedFiles() {
  const commands = [
    ['diff', '--name-only', '--diff-filter=ACMR', 'HEAD', '--', 'src/renderer'],
    ['ls-files', '--others', '--exclude-standard', '--', 'src/renderer'],
  ];
  const files = new Set();
  for (const args of commands) {
    try {
      const output = execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
      for (const line of output.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const full = join(ROOT, trimmed);
        const dot = full.lastIndexOf('.');
        if (dot >= 0 && ALLOWED_EXT.has(full.slice(dot))) {
          files.add(full);
        }
      }
    } catch {
      // info 非 git 环境或命令不可用时，由全量扫描兜底
    }
  }
  return [...files];
}

/**
 * 判断行是否属于大体积内嵌数据，避免 base64 误报
 * @param {string} line 行内容
 * @returns {boolean} 是否跳过
 */
function isEmbeddedDataLine(line) {
  return line.includes('data:image') || line.includes('base64,');
}

/**
 * 扫描单个文件
 * @param {string} file 文件路径
 * @returns {Array<{ file: string; line: number; column: number; label: string; text: string }>} 违规项
 */
function scanFile(file) {
  const violations = [];
  const text = readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (isEmbeddedDataLine(line)) continue;
    for (const pattern of FORBIDDEN_PATTERNS) {
      const match = pattern.re.exec(line);
      if (!match) continue;
      violations.push({
        file: relative(ROOT, file),
        line: index + 1,
        column: match.index + 1,
        label: pattern.label,
        text: line.trim().slice(0, 180),
      });
    }
  }
  return violations;
}

/** 是否只检查变更文件 */
const changedOnly = process.argv.includes('--changed');

/** 扫描文件列表 */
const files = changedOnly ? collectChangedFiles() : collectFiles(SCAN_ROOT);

/** 违规项 */
const violations = files.flatMap(scanFile);

if (violations.length > 0) {
  console.error(`[check-renderer-forbidden-terms] FAIL：发现 ${violations.length} 处内部引擎标识`);
  for (const item of violations) {
    console.error(`  ${item.file}:${item.line}:${item.column} [${item.label}] ${item.text}`);
  }
  process.exit(1);
}

console.log(
  `[check-renderer-forbidden-terms] PASS：已检查 ${files.length} 个 renderer 文件，无 OMP / Oh My Pi 内部标识`,
);
