// info feed_scroll：多源刷内容（跳过已读 + 兴趣画像加权）
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveYunaDirs, loadVendor } from '../runtime';
import type { FeedItem, FeedState } from '../types';

// info 注册 feed_scroll 工具
export function registerFeedScrollTool(server: McpServer): void {
  server.tool(
    'feed_scroll',
    '刷内容：从 B站/知乎/掘金/贴吧/HackerNews/少数派/IT之家/GitHub 拉一批新的视频或贴文，自动跳过刷过的，并按兴趣画像排序。' +
      '刷视频用 bilibili-hot/bilibili-rank/bilibili-search（配 query）/bilibili-trend（配 query）；逛论坛用 zhihu-hot/juejin/tieba-hot/hackernews/sspai/ithome/github；' +
      '看话题或 UP 主新投稿用 bilibili-search 配 query 与 sort=new。不填 source 即 auto 混合拉取。' +
      '可选源：auto/bilibili-hot/bilibili-rank/bilibili-search/bilibili-trend/zhihu-hot/juejin/tieba-hot/hackernews/sspai/ithome/github。',
    {
      source: z.string().optional().describe('内容源 id，默认 auto（混合拉取）'),
      query: z.string().optional().describe('关键词或 UP 主名字（source=bilibili-search 时必填）'),
      count: z.number().int().min(1).max(10).optional().describe('返回条数，默认 6，上限 10'),
      sort: z.enum(['totalrank', 'new', 'hot']).optional().describe('bilibili-search 排序：totalrank 综合（默认）/new 最新/hot 最多播放'),
      mood: z.string().optional().describe('此刻想看什么，空格分隔关键词（如「游戏 独立游戏」），用于结果加权'),
      include_seen: z.boolean().optional().describe('连刷过的也一起返回（默认跳过已读）'),
    },
    async (args) => {
      const { store, sources } = await loadVendor();
      const { stateDir } = resolveYunaDirs();
      const state = store.loadState(stateDir) as FeedState;
      const source = sources.SOURCE_IDS.includes(args.source ?? '') ? (args.source as string) : 'auto';
      const count = Math.max(1, Math.min(args.count ?? 6, 10));
      const seen = new Set(Object.keys(state.seen));
      const result = await sources.scroll({
        source,
        query: args.query ?? '',
        count,
        sort: args.sort ?? '',
        mood: args.mood ?? '',
        taste: state.taste,
        seen,
        includeSeen: args.include_seen === true,
      });
      const items = result.items as FeedItem[];
      if (items.length > 0) {
        store.markSeen(state, items.map((item) => item.id));
        store.rememberItems(state, items);
      }
      store.pruneState(state);
      store.saveState(stateDir, state);
      const lines: string[] = [];
      if (items.length === 0) {
        lines.push(
          `刷完了，没有新的可看（共 ${result.total} 条，其中 ${result.skippedSeen} 条之前刷过）。`,
          '换个源试试，或者传 include_seen=true 把刷过的也翻出来。',
        );
      } else {
        const labels = (result.sources as string[]).join(' + ');
        lines.push(`刷到 ${items.length} 条（${labels || source}），已跳过刷过的 ${result.skippedSeen} 条：`, '');
        items.forEach((item, index) => {
          lines.push(sources.describeItem(item, index));
          if (store.wasShared(state, item.id)) lines.push('   （这条之前分享过）');
        });
        lines.push('', '想发哪条就 feed_share(id=方括号里那个)，它会准备封面图；没意思就别发。');
      }
      if ((result.notes as string[]).length > 0) lines.push('', `备注：${(result.notes as string[]).join(';')}`);
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    },
  );
}
