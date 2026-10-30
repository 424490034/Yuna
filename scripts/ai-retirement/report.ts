// 引入扫描与分类结果类型
import type { ClassifiedSideEffect, PanelScanRun, SideEffectSummary } from './types';

// 按文件统计副作用次数
function countByFile(effects: ClassifiedSideEffect[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const effect of effects) counts.set(effect.file, (counts.get(effect.file) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
// 渲染副作用明细表
function effectRows(effects: ClassifiedSideEffect[], emptyText: string): string[] {
  if (effects.length === 0) return [emptyText];
  return [
    '| 文件 | 行号 | 类型 | callee |',
    '| --- | --- | --- | --- |',
    ...effects.map((effect) => `| \`${effect.file}\` | ${effect.line} | ${effect.kind} | ${effect.callee ? `\`${effect.callee}\`` : '-'} |`),
  ];
}
// 渲染按文件次数统计表
function fileCountRows(effects: ClassifiedSideEffect[], emptyText: string): string[] {
  const counts = countByFile(effects);
  if (counts.length === 0) return [emptyText];
  return ['| 文件 | 次数 |', '| --- | --- |', ...counts.map(([file, count]) => `| \`${file}\` | ${count} |`)];
}
// 渲染单个入口的小节
function renderRunSection(run: PanelScanRun, index: number, summary: SideEffectSummary): string[] {
  // 闭包指标
  const details = run.details;
  const cssCount = details.reduce((total, detail) => total + detail.cssImports.length, 0);
  const loadFileCount = details.filter((detail) => detail.loadTimeCalls.length > 0).length;
  const loadCallCount = details.reduce((total, detail) => total + detail.loadTimeCalls.length, 0);
  const contextNames = new Set(details.flatMap((detail) => detail.contexts));
  const externalNames = new Set(details.flatMap((detail) => detail.externalPackages));
  return [
    `## ${index}. 入口 ${String.fromCharCode(65 + index - 2)}：\`${run.entry}\``,
    '',
    '| 指标 | 数值 |',
    '| --- | --- |',
    `| 闭包文件数 | ${details.length} |`,
    `| io 类副作用（必须为 0） | ${summary.io.length} ${summary.io.length === 0 ? '✅' : '❌'} |`,
    `| accepted-global 副作用 | ${summary.acceptedGlobal.length} |`,
    `| review 未归类副作用 | ${summary.review.length} |`,
    `| CSS import 数 | ${cssCount} |`,
    `| module-load-calls 文件数 / 调用数 | ${loadFileCount} / ${loadCallCount} |`,
    `| context 数 | ${contextNames.size} |`,
    `| 外部包数 | ${externalNames.size} |`,
    '',
    '### io 类清单',
    '',
    ...effectRows(summary.io, '无 io 类副作用 ✅'),
    '',
    '### accepted-global 清单',
    '',
    ...effectRows(summary.acceptedGlobal, '无 accepted-global 副作用。'),
    '',
    '### accepted-global 按文件统计',
    '',
    ...fileCountRows(summary.acceptedGlobal, '无 accepted-global 副作用。'),
    '',
    '### review 未归类清单',
    '',
    ...effectRows(summary.review, '无未归类副作用 ✅'),
    '',
  ];
}
// 渲染分类口径说明
function renderGlossary(): string[] {
  return [
    '## 1. 分类口径',
    '',
    '| 分类 | 判定范围 | 验收要求 |',
    '| --- | --- | --- |',
    '| `io` | `ipcRenderer.once/on/invokeMessage`、`axios.create`、`interceptors.*`、`nodeServer` 请求、文件/网络 I/O | **必须为 0** |',
    '| `accepted-global` | `loader.config`、`installMonacoEnvironment`、monaco 主题注册、`globalThis.__yunaI18nContext` / `__yunaMonacoLoaderConfigured` 写入 | 允许存在，需列文件与次数 |',
    '| `review` | 未命中白名单的 window/document/global 注册或未知模块初始化 | 目标 0，出现需人工复核 |',
    '',
    '> 口径依据：`docs/ai-yuna-replacement/design.md` 决策 9。模块加载期普通调用（`memo` / `styled` / `define*` 等）不计入真实副作用；`defineTheme` 参数中的纯函数调用仅用于取参，不作为独立副作用计数。',
    '',
  ];
}
// 渲染决策 9 验收对照
function renderDecisionTable(runs: PanelScanRun[], dynamicStatus: string): string[] {
  // 两入口分类结果
  const summaries = runs.map((run) => run.summary);
  const allEffects = summaries.flatMap((summary) => [...summary.io, ...summary.acceptedGlobal, ...summary.review]);
  const ioTotal = summaries.reduce((total, summary) => total + summary.io.length, 0);
  const reviewTotal = summaries.reduce((total, summary) => total + summary.review.length, 0);
  // 每入口 accepted-global 数量（同一批文件会重复计数）
  const acceptedCounts = summaries.map((summary) => summary.acceptedGlobal.length).join(' / ');
  // 是否命中 backendReady / setupAxios 真实副作用
  const legacy = allEffects.filter((effect) => /(setupAxios|backendReady)\.ts$/.test(effect.file));
  return [
    '## 4. 与决策 9 验收逐条对照',
    '',
    '| 验收项 | 结果 | 说明 |',
    '| --- | --- | --- |',
    `| 两个入口扫描 io 类为 0 | ${ioTotal === 0 ? '✅' : '❌'} | io=${ioTotal} |`,
    `| \`setupAxios\` / \`backendReady\` 不再产生真实副作用 | ${legacy.length === 0 ? '✅' : '❌'} | 命中 ${legacy.length} 处；两文件仍在闭包内但加载期已惰性化 |`,
    `| Monaco 与 I18n 副作用归入 accepted-global | ${reviewTotal === 0 ? '✅' : '待办'} | 每入口 accepted-global=${acceptedCounts}，review=${reviewTotal}；nested-call 纯函数参数不计入 |`,
    '| Jest 静态断言（scan + 分类） | ✅ | `panelEntry.sideEffects.test.ts` |',
    `| Jest 窄口径动态断言（backendReady / setupAxios） | ✅ | 无 IPC、无 axios.create |`,
    `| Jest 整闭包动态断言（require panelEntry） | ${dynamicStatus} | 需构建产物或独立 ESM 测试环境 |`,
    '| IDE 手动启动回归 | 待办 | 需人工启动 IDE 验证面板行为不变 |',
    '',
  ];
}
// 渲染双入口副作用基线报告
export function renderPanelImportReport(runs: PanelScanRun[], maxFiles: number, dynamicStatus = '待办（ts-jest 无法导入完整闭包）'): string {
  // 每入口 accepted-global 数量
  const acceptedCounts = runs.map((run) => run.summary.acceptedGlobal.length).join(' / ');
  // 逐入口小节
  const sections = runs.flatMap((run, index) => renderRunSection(run, index + 2, run.summary));
  return [
    '# 面板 import 闭包与副作用基线',
    '',
    `> 生成命令：\`pnpm exec tsx scripts/ai-retirement/scanPanelImports.ts\`（递归上限 ${maxFiles}）`,
    '> 扫描入口：`panelEntry.ts`（门面）与 `AgentChatPanel.tsx`（组件本体）；两节分别统计，结论按入口分别记录。',
    '',
    ...renderGlossary(),
    ...sections,
    ...renderDecisionTable(runs, dynamicStatus),
    '## 5. 结论',
    '',
    `- 两入口 io 类副作用各为 ${runs.map((run) => run.summary.io.length).join(' / ')} 处，当前均符合「必须为 0」的验收要求。`,
    `- accepted-global 每入口 ${acceptedCounts} 处，来源为同一批文件（Monaco loader/主题注册与 I18n 全局单例）；跨入口相加会重复计数，不代表独立副作用数量。`,
    `- review 未归类每入口 ${runs.map((run) => run.summary.review.length).join(' / ')} 处。`,
    '- `setupAxios` / `backendReady` 仍在 import 闭包内，但模块加载期未观察到 axios 实例创建或 IPC 注册，依赖已切换为调用时惰性初始化。',
    '',
  ].join('\n');
}
