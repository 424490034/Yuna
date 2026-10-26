// 引入扫描条目类型
import type { PanelImportDetail } from './types';

// 渲染面板 import 闭包报告
export function renderPanelImportReport(details: PanelImportDetail[], maxFiles: number): string {
  // CSS 导入、模块加载调用与真实副作用
  const css = details.flatMap((entry) => entry.cssImports.map((item) => ({ file: entry.file, ...item })));
  const loadCalls = details.flatMap((entry) => entry.loadTimeCalls.map((item) => ({ file: entry.file, ...item })));
  const loadFiles = details.filter((entry) => entry.loadTimeCalls.length > 0);
  const real = details.flatMap((entry) => entry.realSideEffects.map((item) => ({ file: entry.file, ...item })));
  const realFiles = new Set(real.map((item) => item.file));
  // document/window 真实副作用
  const docWindow = real.filter((item) => /^(window|document)-(access|write)$/.test(item.kind));
  // 外部包与 context 聚合
  const ext = new Map<string, number>();
  const ctx = new Map<string, string[]>();
  for (const entry of details) {
    for (const pkg of entry.externalPackages) ext.set(pkg, (ext.get(pkg) ?? 0) + 1);
    for (const name of entry.contexts) ctx.set(name, [...(ctx.get(name) ?? []), entry.file]);
  }
  // 截断判断与 Top 20 外部依赖
  const truncated = details.length > maxFiles;
  const topExt = [...ext.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20);
  // 模块加载调用按文件汇总
  const loadRows = loadFiles.length === 0
    ? ['无模块加载期调用。']
    : ['| 文件 | 调用数 |', '| --- | --- |', ...loadFiles.sort((a, b) => b.loadTimeCalls.length - a.loadTimeCalls.length || a.file.localeCompare(b.file)).map((entry) => `| \`${entry.file}\` | ${entry.loadTimeCalls.length} |`)];
  // 真实副作用明细（行号 + 类型 + callee）
  const realRows = real.length === 0
    ? ['无真实副作用。']
    : ['| 文件 | 行号 | 类型 | callee |', '| --- | --- | --- | --- |', ...real.map((item) => {
        const entry = details.find((detail) => detail.file === item.file);
        const matches = entry?.loadTimeCalls.filter((candidate) => candidate.line === item.line) ?? [];
        const call = item.kind === 'nested-call' ? matches[matches.length - 1] : matches[0];
        return `| \`${item.file}\` | ${item.line} | ${item.kind} | ${call ? `\`${call.callee}\`` : '-'} |`;
      })];
  // Context 与外部依赖表格
  const ctxRows = ctx.size === 0 ? ['无 context hook 调用。'] : ['| Context | 调用文件 |', '| --- | --- |', ...[...ctx.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, files]) => `| \`${name}\` | ${files.map((file) => `\`${file}\``).join('<br>')} |`)];
  const extRows = topExt.length === 0 ? ['无外部依赖。'] : ['| 包名 | 直接导入文件数 |', '| --- | --- |', ...topExt.map(([name, count]) => `| \`${name}\` | ${count} |`)];
  // 结论段（按 design.md:32 的真实承诺展开）
  const cssLine = css.length === 0 ? 'CSS 自 import：0 处 ✅ 与 design.md:32 一致。' : `CSS 自 import：${css.length} 处 ❌ 与 design.md:32 不一致。`;
  const docLine = docWindow.length === 0
    ? '模块级 document/window 副作用：0 处 ✅ 与 design.md:32 一致。'
    : `模块级 document/window 副作用：${docWindow.length} 处 ❌ 与 design.md:32 不一致；backendReady.ts 在模块加载期访问 window 并注册 IPC 监听。`;
  const realLine = `其他真实副作用：${real.length - docWindow.length} 处（axios/monaco/globalThis 等）；design.md:32 未逐项承诺为 0，但 import 时即执行，属于嵌入适配风险。`;
  const summary = `准确表述：面板依赖树自 import CSS ${css.length} 处；模块级 document/window 副作用 ${docWindow.length} 处；真实模块初始化副作用 ${real.length} 处。module-load-calls 的 ${loadFiles.length} 个文件仅为加载期调用（多为 memo/styled/define*），不能等同副作用。不能表述为「import 组件本身不引入任何样式或副作用」。`;
  return [
    '# 面板 import 闭包与 shell 依赖盘点',
    '',
    `> 生成命令：\`pnpm exec tsx scripts/ai-retirement/scanPanelImports.ts\`（入口 \`${details[0]?.file ?? '-'}\`）`,
    '',
    '## 1. 概览',
    '',
    '| 指标 | 数值 |',
    '| --- | --- |',
    `| 闭包文件数 | ${details.length} |`,
    `| CSS import 数 | ${css.length} |`,
    `| module-load-calls 文件数 / 总调用数 | ${loadFiles.length} / ${loadCalls.length} |`,
    `| real-side-effects 文件数 / 总位置数 | ${realFiles.size} / ${real.length} |`,
    `| 其中 document/window 副作用位置数 | ${docWindow.length} |`,
    `| context 覆盖数 | ${ctx.size} |`,
    `| 外部包数 | ${ext.size} |`,
    `| 递归上限 | ${maxFiles}（${truncated ? '已超上限，截断' : '未截断'}） |`,
    '',
    '## 2. CSS 自 import 清单',
    '',
    ...(css.length === 0 ? ['无 CSS 自 import。'] : css.map((item) => `- \`${item.file}:${item.line}\` \`${item.spec}\``)),
    '',
    '## 3. 模块加载期调用（module-load-calls）',
    '',
    '> 口径：模块顶层执行的全部调用，含声明初始化（`const x = f()`）、IIFE 与语句级调用；其中大量为 `memo` / `styled` / `define*` 等纯初始化包装，不等同副作用。',
    '',
    ...loadRows,
    '',
    '## 4. 真实副作用清单（real-side-effects）',
    '',
    '> 口径：在 module-load-calls 基础上，仅保留 document/window/globalThis 访问与写入、事件/IPC 注册、axios/monaco 等库级注册。',
    '',
    ...realRows,
    '',
    '## 5. Context 依赖聚合',
    '',
    ...ctxRows,
    '',
    '## 6. 外部依赖 Top 20',
    '',
    ...extRows,
    '',
    '## 7. 结论',
    '',
    `对照依据：\`docs/ai-yuna-replacement/design.md:32\`（决策 2）承诺「面板依赖树自 import CSS：0 处、模块级 document/window 副作用：0 处」。`,
    '',
    `- ${cssLine}`,
    `- ${docLine}`,
    `- ${realLine}`,
    '',
    summary,
    '',
    `Context 依赖共 ${ctx.size} 项；若包含 \`appShellContexts\` 系列，需在适配层以 props / 默认值补位；\`useI18n\` 对应必需 I18nContext。`,
    '',
  ].join('\n');
}
