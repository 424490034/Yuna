// 引入文件系统能力
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
// 引入作用域改写内核
import { transformCss } from './transform';
// 引入改写结果类型
import type { TransformResult } from './transform';
// 引入冲突与泄漏检测入口
import { findConflicts, findLeaks } from './intersect';
// 引入冲突条目类型
import type { ConflictEntry } from './intersect';

// 仓库根目录（本文件位于 scripts/yuna-scope）
const ROOT_DIR = path.resolve(__dirname, '..', '..');
// yuna 样式源目录
const YUNA_STYLE_DIR = path.join(ROOT_DIR, 'src/renderer/packages/ide/src/features/yuna/styles');
// 宿主全局样式文件
const HOST_CSS_FILE = path.join(ROOT_DIR, 'src/renderer/index.css');
// 渲染层源码目录
const RENDERER_SRC_DIR = path.join(ROOT_DIR, 'src/renderer/src');
// 报告输出文件
const REPORT_FILE = path.join(ROOT_DIR, 'docs/ai-yuna-replacement/yuna-scope-report.md');
// 参与作用域改写的源文件名（与 Vite 插件保持一致，含编辑器对话栏样式）
const SOURCE_FILE_NAMES = ['index', 'tokens', 'theme-dark', 'theme-light', 'motion', 'mac-codex', 'terminal-window', 'appended', 'editor-layout'];
// 报告冲突清单展示上限
const CONFLICT_LIST_LIMIT = 50;
// 工具类候选白名单
const UTILITY_KEYWORDS = new Set([
  'flex', 'inline-flex', 'grid', 'inline-grid', 'block', 'inline-block',
  'hidden', 'static', 'relative', 'absolute', 'fixed', 'sticky',
  'active', 'bubble', 'content-box',
]);
// 匹配源码字符串字面量内容
const STRING_LITERAL_PATTERN = /"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g;
// 纳入扫描的源码扩展名
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);

// 单文件处理记录
interface FileRecord {
  // 文件名（不含扩展名）
  name: string;
  // 源文件行数
  lines: number;
  // 改写结果
  result: TransformResult;
}

// 递归收集目录下的 ts/tsx 文件
function collectSourceFiles(dir: string): string[] {
  // 收集结果
  const files: string[] = [];
  // 遍历目录项
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // 拼接完整路径
    const fullPath = path.join(dir, entry.name);
    // 子目录递归收集
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
      continue;
    }
    // 仅收集目标扩展名
    if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  // 返回收集结果
  return files;
}

// 从源码字符串字面量中提取候选工具类名
function extractUtilityClasses(files: string[]): string[] {
  // 命中的工具类集合
  const found = new Set<string>();
  // 逐个扫描源码文件
  for (const file of files) {
    // 读取源码文本
    const content = readFileSync(file, 'utf8');
    // 逐个匹配字符串字面量
    for (const match of content.matchAll(STRING_LITERAL_PATTERN)) {
      // 取字面量内容
      const literal = match[1] ?? match[2] ?? match[3] ?? '';
      // 按空白拆分候选 token
      for (const token of literal.split(/\s+/)) {
        // 仅保留白名单内的工具类
        if (UTILITY_KEYWORDS.has(token)) {
          found.add(token);
        }
      }
    }
  }
  // 排序后返回，保证结果稳定
  return [...found].sort();
}

// 统计源文件行数
function countLines(source: string): number {
  // 空文件按 0 行计
  return source === '' ? 0 : source.split(/\r?\n/).length;
}

// 读取并改写单个源文件
function processSource(name: string): FileRecord {
  // 读取源文件文本
  const source = readFileSync(path.join(YUNA_STYLE_DIR, `${name}.css`), 'utf8');
  // 返回行数、改写结果
  return { name, lines: countLines(source), result: transformCss(source) };
}

// 渲染源文件统计表格行
function renderStatsRows(records: FileRecord[]): string[] {
  // 每个文件一行
  return records.map((record) => {
    // 取改写统计
    const stats = record.result.stats;
    // 拼装表格行
    return `| ${record.name}.css | ${record.lines} | ${stats.total} | ${stats.prefixed} | ${stats.dropped} | ${stats.rootVarRewrites} |`;
  });
}

// 渲染指定来源的冲突表格行
function renderConflictRows(
  conflicts: ConflictEntry[],
  source: ConflictEntry['source'],
): string[] {
  // 过滤指定来源并按上限截断
  const shown = conflicts
    .filter((entry) => entry.source === source)
    .slice(0, CONFLICT_LIST_LIMIT);
  // 无冲突时输出占位行
  if (shown.length === 0) {
    return ['| - | （无） |'];
  }
  // 逐条输出编号与选择器
  return shown.map(
    (entry, index) => `| ${index + 1} | \`${entry.selector}\` |`,
  );
}

// 渲染完整报告文本
function renderReport(input: {
  // 源文件处理记录
  records: FileRecord[];
  // 出站泄漏清单
  leaks: string[];
  // 入站冲突清单
  conflicts: ConflictEntry[];
}): string {
  // 解构入参
  const { records, leaks, conflicts } = input;
  // 宿主入站冲突
  const hostConflicts = conflicts.filter((entry) => entry.source === 'host');
  // 工具类入站冲突
  const tailwindConflicts = conflicts.filter(
    (entry) => entry.source === 'tailwind',
  );
  // 是否达到 P0-2 门禁条件
  const gateReady = leaks.length === 0 && hostConflicts.length === 0;
  // 报告结论
  const conclusion = gateReady
    ? '结论：出站泄漏为 0 且宿主入站冲突为 0，本报告可作为 P0-2（宿主全局样式与 yuna 作用域隔离）门禁证据。'
    : `结论：当前存在 ${leaks.length} 条出站泄漏与 ${hostConflicts.length} 条宿主入站冲突，暂不能作为 P0-2 门禁通过的证据；需按第 2 节与第 3.1 节清单处理或明确豁免后复跑本命令。`;
  // 按段落拼装报告
  return [
    '# yuna 作用域冲突与泄漏统计报告',
    '',
    '> 生成命令：`pnpm exec tsx scripts/yuna-scope/cli.ts`',
    '',
    '## 1. 源文件改写统计',
    '',
    '| 文件 | 行数 | 选择器总数 | 已加前缀 | 已丢弃 | :root 改写 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...renderStatsRows(records),
    '',
    '## 2. 出站泄漏（findLeaks）',
    '',
    `共 ${leaks.length} 条。`,
    '',
    ...(leaks.length === 0 ? ['无泄漏。'] : leaks.map((item) => `- \`${item}\``)),
    '',
    '## 3. 入站污染（findConflicts）',
    '',
    `共 ${conflicts.length} 条（host ${hostConflicts.length} 条，tailwind ${tailwindConflicts.length} 条）。`,
    '',
    `### 3.1 宿主全局（source=host，前 ${CONFLICT_LIST_LIMIT} 条）`,
    '',
    '| # | selector |',
    '| --- | --- |',
    ...renderConflictRows(conflicts, 'host'),
    '',
    `### 3.2 工具类（source=tailwind，前 ${CONFLICT_LIST_LIMIT} 条）`,
    '',
    '> 说明：tailwind 组为候选级提示，来源为字符串字面量启发式提取，不构成确定性污染结论。',
    '',
    '| # | selector |',
    '| --- | --- |',
    ...renderConflictRows(conflicts, 'tailwind'),
    '',
    '## 4. 提取口径',
    '',
    '- 比较单位为 class token：除属性选择器与引号文本外，任意位置的 `.class` 均计入 class 集合（含 `:not()` / `:is()` / `:has()` / `:where()` 等函数型伪类参数），仅排除作用域类名 `yuna-scope`。',
    '- 冲突粒度：每个命中的类名输出一条（`selector` 形如 `.active`），同名类按来源去重，host 保留宿主文件出现顺序，tailwind 保留候选类排序。',
    '- 工具类候选提取：递归扫描 `src/renderer/src/**/*.{ts,tsx}` 的全部字符串字面量（含 `className` 值与模板字面量片段），按空白拆分后仅保留白名单 token。',
    '- 泄漏判定：以 `transformCss` 改写后的 8 个文件拼接产物为输入，逐条逗号拆分后的选择器判定，`@keyframes` 与 `@font-face` 内部除外。',
    '',
    '## 5. 结论',
    '',
    conclusion,
    '',
  ].join('\n');
}

// 执行统计流程并生成报告
function main(): void {
  // 逐个处理源文件
  const records = SOURCE_FILE_NAMES.map(processSource);
  // 拼接作用域产物
  const scopedCss = records.map((record) => record.result.css).join('\n');
  // 读取宿主全局样式
  const hostCss = readFileSync(HOST_CSS_FILE, 'utf8');
  // 提取候选工具类
  const utilityClasses = extractUtilityClasses(collectSourceFiles(RENDERER_SRC_DIR));
  // 检测出站泄漏
  const leaks = findLeaks(scopedCss);
  // 检测入站冲突
  const conflicts = findConflicts(scopedCss, hostCss, utilityClasses);
  // 确保报告目录存在
  mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  // 写出报告
  writeFileSync(REPORT_FILE, renderReport({ records, leaks, conflicts }), 'utf8');
  // 统计宿主冲突数
  const hostCount = conflicts.filter((entry) => entry.source === 'host').length;
  // 控制台输出一行摘要
  console.log(
    `yuna 作用域统计：文件数=${records.length}，泄漏数=${leaks.length}，冲突数=${conflicts.length}（host=${hostCount}，tailwind=${conflicts.length - hostCount}）`,
  );
  // 存在泄漏或宿主冲突时退出码为 1
  process.exitCode = leaks.length > 0 || hostCount > 0 ? 1 : 0;
}

// 启动 CLI
main();
