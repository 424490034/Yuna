// info 延迟工具系统提示词生成器
// info 将延迟曝光的工具清单转为系统提示词片段，告知模型可用 tool_search 发现这些工具
// info 对齐 cherry-studio getDeferredToolsSystemPrompt — 按 namespace 分组统计，避免逐条列出浪费 token

import type { DeferredToolEntry } from './types';

// info 生成延迟工具清单的系统提示词片段
// info 按 namespace 分组统计数量，模型看到清单后可用 tool_search 按命名空间/关键词发现具体工具
// info @param entries 延迟曝光的工具清单
// info @returns 系统提示词片段（XML 风格），空数组返回空字符串
export function getDeferredToolsSystemPrompt(
  entries: DeferredToolEntry[],
): string {
  if (entries.length === 0) return '';

  // info 按 namespace 分组统计
  const namespaceCount = new Map<string, number>();
  for (const entry of entries) {
    const count = namespaceCount.get(entry.namespace) ?? 0;
    namespaceCount.set(entry.namespace, count + 1);
  }

  // info 按 namespace 字母序排序，保证输出确定性（对齐 cherry-studio）
  const sortedNamespaces = [...namespaceCount.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  );

  // info 生成 XML 风格的清单（标签命名对齐 cherry-studio deferredTools.ts）
  const lines: string[] = [
    '<deferred-tools>',
    'The following tool namespaces have been deferred to save context.',
    'Use the tool_search tool to discover them by namespace or keyword,',
    'then use tool_invoke to call them.',
    '',
  ];

  for (const [namespace, count] of sortedNamespaces) {
    lines.push(`  <namespace name="${namespace}" count="${count}" />`);
  }

  lines.push('');
  lines.push(`Total deferred tools: ${entries.length}`);
  lines.push('</deferred-tools>');

  return lines.join('\n');
}
