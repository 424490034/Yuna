// info feed_history：浏览与分享记录 + 兴趣画像
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveYunaDirs, loadVendor } from '../runtime';
import type { FeedRecentItem, FeedState } from '../types';

// info 注册 feed_history 工具
export function registerFeedHistoryTool(server: McpServer): void {
  server.tool(
    'feed_history',
    '看最近刷过/分享过什么：避免重复推荐，或回答「最近刷到啥」。附兴趣画像（权重最高的关键词）。',
    {
      limit: z.number().int().min(1).max(30).optional().describe('条数，默认 8，上限 30'),
      only_shared: z.boolean().optional().describe('true = 只看分享过的'),
    },
    async (args) => {
      const { store, text } = await loadVendor();
      const { stateDir } = resolveYunaDirs();
      const state = store.loadState(stateDir) as FeedState;
      const limit = Math.max(1, Math.min(args.limit ?? 8, 30));
      const lines: string[] = [];
      const shared = state.shared.slice(-limit).reverse();
      lines.push(`分享过 ${state.shared.length} 条，最近 ${shared.length} 条：`);
      if (shared.length === 0) lines.push('  （还没分享过）');
      for (const row of shared) {
        lines.push(
          `- [${new Date(row.at).toLocaleString('zh-CN', { hour12: false }).slice(5, 16)}] ${text.clip(row.title, 50)} · ${row.sourceLabel ?? row.source} · ${row.url}`,
        );
        if (row.comment) lines.push(`    配的话：${text.clip(row.comment, 60)}`);
      }
      if (args.only_shared !== true) {
        const recent = Object.values(state.recent as Record<string, FeedRecentItem>)
          .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
          .filter((item) => !store.wasShared(state, item.id))
          .slice(0, limit);
        lines.push('', `刷过但没分享的（最近 ${recent.length} 条）：`);
        if (recent.length === 0) lines.push('  （没有）');
        for (const item of recent) {
          lines.push(`- ${text.clip(item.title, 50)} · ${item.sourceLabel} · ${text.humanAge(item.at)} · ${item.url}`);
        }
      }
      const tasteKeys = Object.keys(state.taste)
        .sort((a, b) => state.taste[b] - state.taste[a])
        .slice(0, 12);
      if (tasteKeys.length > 0) {
        lines.push('', `兴趣画像（权重最高的词）：${tasteKeys.join('、')}`);
      }
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    },
  );
}
