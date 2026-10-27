// 引入文件系统能力
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
// 引入文件分析器
import { analyzeFile } from './analyze';
// 引入副作用分类器
import { summarizeSideEffects } from './classify';
// 引入报告渲染器
import { renderPanelImportReport } from './report';
// 引入默认上限与条目类型
import { DEFAULT_MAX_FILES } from './types';
import type { PanelImportDetail, PanelImportEntry, PanelScanRun } from './types';

// 对外保留条目类型与默认上限
export { DEFAULT_MAX_FILES };
export type { LoadTimeCall, PanelImportDetail, PanelImportEntry, PanelScanRun, RealSideEffect, SideEffectClass, SideEffectSummary } from './types';
// 仓库根（本文件位于 scripts/ai-retirement）
const ROOT = path.resolve(__dirname, '..', '..');
// 验收入口一：yuna 面板门面
const PANEL_ENTRY_FACADE = path.join(ROOT, 'src/renderer/packages/ide/src/features/yuna/panelEntry.ts');
// 验收入口二：面板组件本体
const PANEL_ENTRY = path.join(ROOT, 'src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx');
// 报告输出路径（基于仓库根）
const REPORT_PATH = path.join(ROOT, 'docs/ai-yuna-replacement/panel-import-closure.md');
// 向上查找 package.json 所在目录作为仓库根
function findRoot(entryAbs: string): string {
  // 从入口目录逐级向上
  let dir = path.dirname(entryAbs);
  for (;;) {
    if (existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.dirname(entryAbs);
    dir = parent;
  }
}
// 归一化为相对仓库根的正斜杠路径
function relativeToRoot(absPath: string): string {
  return path.relative(findRoot(absPath), absPath).split(path.sep).join('/');
}
// 带明细的闭包扫描
export function scanWithDetails(entry: string, options?: { maxFiles?: number }): PanelImportDetail[] {
  // 归一化上限、入口绝对路径与仓库根
  const maxFiles = Math.max(1, Math.floor(options?.maxFiles ?? DEFAULT_MAX_FILES));
  const entryAbs = path.resolve(entry), root = findRoot(entryAbs);
  // 已访问集合与结果
  const visited = new Set<string>(), details: PanelImportDetail[] = [];
  // 深度优先递归
  const visit = (absPath: string): void => {
    if (details.length >= maxFiles || visited.has(absPath)) return;
    visited.add(absPath);
    const analysis = analyzeFile(absPath, root);
    details.push(analysis.detail);
    for (const file of analysis.localFiles) visit(file);
  };
  visit(entryAbs);
  return details;
}
// 对外扫描接口（返回固定字段与新增统计字段）
export function scan(entry: string, options?: { maxFiles?: number }): PanelImportEntry[] {
  return scanWithDetails(entry, options).map(({ file, imports, sideEffects, contexts, loadTimeCalls, realSideEffects }) => ({ file, imports, sideEffects, contexts, loadTimeCalls, realSideEffects }));
}
// 扫描单入口并生成副作用分类结果
export function scanRun(entry: string, options?: { maxFiles?: number }): PanelScanRun {
  // 入口绝对路径与闭包明细
  const entryAbs = path.resolve(entry);
  const details = scanWithDetails(entryAbs, options);
  return { entry: relativeToRoot(entryAbs), details, summary: summarizeSideEffects(details) };
}
// 执行扫描并写出双入口报告
function main(): void {
  // 两个验收入口的分类结果
  const runs = [scanRun(PANEL_ENTRY_FACADE), scanRun(PANEL_ENTRY)];
  // 确保目录并写出报告
  mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, renderPanelImportReport(runs, DEFAULT_MAX_FILES), 'utf8');
  // 控制台摘要
  for (const run of runs) console.log(`入口 ${run.entry}：文件数=${run.details.length}，io=${run.summary.io.length}，accepted-global=${run.summary.acceptedGlobal.length}，review=${run.summary.review.length}`);
  console.log(`报告=${path.relative(ROOT, REPORT_PATH)}`);
}
// 仅在直接执行时启动 CLI
if (require.main === module) main();
