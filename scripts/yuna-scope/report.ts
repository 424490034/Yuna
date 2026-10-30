// 引入统计指标类型
import type { SelectorStats } from './transform';

// 把选择器统计格式化为 markdown 片段
export function formatStats(stats: SelectorStats, label: string): string {
  // 逐行拼接标题、表头与四行统计
  const lines = [
    `### ${label}`,
    '',
    '| 指标 | 数值 |',
    '| --- | --- |',
    `| 选择器总数 | ${stats.total} |`,
    `| 已加前缀 | ${stats.prefixed} |`,
    `| 已丢弃规则 | ${stats.dropped} |`,
    `| :root 变量改写 | ${stats.rootVarRewrites} |`,
    '',
  ];
  // 以换行符连接输出
  return lines.join('\n');
}
