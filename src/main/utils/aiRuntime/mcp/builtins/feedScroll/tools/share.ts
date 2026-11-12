// info feed_share：把一条内容准备成可分享的样子（封面落盘 + 分享文案 + 兴趣加权）
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveYunaDirs, loadVendor } from '../runtime';
import type { FeedItem, FeedState, PreparedCover } from '../types';

// info 注册 feed_share 工具
export function registerFeedShareTool(server: McpServer): void {
  server.tool(
    'feed_share',
    '把刷到的一条内容准备成可分享的样子：下载封面图到本地媒体目录并返回路径，同时记入「已分享」和兴趣画像。' +
      '之后在渠道会话里把封面路径交给 send_file_to_channel 发图，正文自己写一两句（带上链接）。' +
      'id 传 feed_scroll 返回的那个，或者直接传一条 http(s) 链接（自己找的、别人丢过来的都行，B站链接会去取标题封面）。' +
      '同一内容重复调用不会重复计数；没刷过的内容先 feed_scroll 一次再来。',
    {
      id: z.string().describe('feed_scroll 返回的 id（如 bilibili:BV1xx），或者一条 http(s) 链接'),
      comment: z.string().optional().describe('可选：你打算配的那句话（只记进账本，不会替你发）'),
      send_image: z.boolean().optional().describe('默认 true；false = 只准备文字分享，不下载封面'),
    },
    async (args) => {
      const { store, sources, card, text } = await loadVendor();
      const { stateDir, mediaDir } = resolveYunaDirs();
      const state = store.loadState(stateDir) as FeedState;
      let item = store.findItem(state, args.id) as FeedItem | null;
      if (!item && /^https?:\/\//i.test(String(args.id ?? '').trim())) {
        try {
          item = (await sources.itemFromUrl(args.id)) as FeedItem;
          store.rememberItems(state, [item]);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return {
            content: [{ type: 'text' as const, text: `这条链接我没解析出来：${message}。那就只发文字链接吧，别编标题。` }],
          };
        }
      }
      if (!item) {
        return {
          content: [{ type: 'text' as const, text: `账本里找不到 ${args.id}。先 feed_scroll 刷一轮，再拿返回的 id 来分享（链接也可以直接传）。` }],
        };
      }
      const repeated = store.wasShared(state, item.id);
      let cover: PreparedCover | null = null;
      if (args.send_image !== false && item.cover) {
        cover = (await card.prepareCover(item, { mediaDir })) as PreparedCover | null;
      }
      if (!repeated) {
        store.markShared(state, item, { comment: args.comment ?? '', keywords: text.keywordsOf(item) });
      }
      store.pruneState(state);
      store.saveState(stateDir, state);

      const lines: string[] = [];
      lines.push(`${repeated ? '又分享了一次' : '记下了'}：《${text.clip(item.title, 60)}》（${item.sourceLabel}）`);
      lines.push(`链接：${item.url}`);
      if (cover?.path) lines.push(`封面图（本地，直接交给 send_file_to_channel）：${cover.path}`);
      else if (cover?.url) lines.push(`封面图（直链，先 grab_image 落盘再交给 send_file_to_channel）：${cover.url}`);
      else lines.push(args.send_image === false ? '按你的要求没有准备封面图，只发文字。' : '这条没有可用的封面图，只发文字就行。');
      if (cover?.note) lines.push(`备注：${cover.note}`);
      lines.push('');
      lines.push('接下来：在渠道会话里把封面路径交给 send_file_to_channel 发出去；没有这个工具的会话，就把路径交给图片/文件工具或直接给用户。');
      lines.push('正文写你自己的一两句话并带上链接；封面路径只交给工具，别写进回复正文。');
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    },
  );
}
