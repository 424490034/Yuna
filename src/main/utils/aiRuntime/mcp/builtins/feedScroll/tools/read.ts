// info feed_read：读正文/热评/字幕/关键帧
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveYunaDirs, loadVendor } from '../runtime';
import type { FeedItem, FeedReadBlock, FeedState } from '../types';

// info 注册 feed_read 工具
export function registerFeedReadTool(server: McpServer): void {
  server.tool(
    'feed_read',
    '看内容：把一条视频/贴文里面读出来——正文、热评、字幕、B站关键帧图。想评论或总结一条内容之前先读它，别只凭标题下结论。' +
      'B站关键帧图为 10×10 雪碧图链接（返回 URL，可交视觉/视频理解工具分析）；字幕多数视频需登录态，拿不到会明说；知乎不登录读不到正文。',
    {
      id: z.string().describe('feed_scroll 返回的 id（如 bilibili:BV1xx），或一条 http(s) 链接'),
      parts: z.string().optional().describe('要读哪几块，逗号分隔：text/comments/subtitles/frames；默认全读'),
      max_chars: z.number().int().min(100).max(4000).optional().describe('正文最多读多少字，默认 1200，上限 4000'),
    },
    async (args) => {
      const { store, sources, read, text } = await loadVendor();
      const { stateDir } = resolveYunaDirs();
      const state = store.loadState(stateDir) as FeedState;
      let item = store.findItem(state, args.id) as FeedItem | null;
      const preNotes: string[] = [];
      if (!item && /^https?:\/\//i.test(String(args.id ?? '').trim())) {
        try {
          item = (await sources.itemFromUrl(args.id)) as FeedItem;
          store.rememberItems(state, [item]);
          store.pruneState(state);
          store.saveState(stateDir, state);
        } catch (error) {
          // info 元信息解析失败（JS 渲染页/反爬）退回最简条目硬抽正文
          const host = (() => {
            try {
              return new URL(String(args.id)).host.replace(/^www\./, '');
            } catch {
              return '链接';
            }
          })();
          item = {
            id: `url:${args.id}`,
            source: 'url',
            sourceLabel: host,
            kind: 'post',
            title: String(args.id),
            url: String(args.id),
            cover: '',
            desc: '',
            extra: '',
            stats: {},
            tags: [],
          };
          preNotes.push(`没能解析出标题/封面（${error instanceof Error ? error.message : String(error)}），下面是直接从页面里抽的正文`);
        }
      }
      if (!item) {
        return {
          content: [{ type: 'text' as const, text: `账本里找不到 ${args.id}。先 feed_scroll 刷一轮，或者直接传链接。` }],
        };
      }
      const parts = String(args.parts ?? '')
        .split(/[,，\s]+/)
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
      const { blocks, notes } = await read.readItem(item, { parts, maxChars: args.max_chars });
      const readBlocks = blocks as FeedReadBlock[];
      const readNotes = notes as string[];
      readNotes.unshift(...preNotes);
      const lines: string[] = [`《${text.clip(item.title, 70)}》（${item.sourceLabel}）`, item.url, ''];
      if (readBlocks.length === 0) lines.push('（什么都没读到）');
      for (const block of readBlocks) {
        lines.push(`【${block.title}】`);
        for (const line of block.lines) lines.push(String(line));
        lines.push('');
      }
      const frames = readBlocks.find((block) => block.title.startsWith('关键帧图'));
      if (frames) {
        lines.push('', '想看画面：把「关键帧图」那行的链接交给视频/图片理解工具（video_storyboard/video_zoom 或视觉模型），别把链接贴进回复正文。');
      }
      if (readNotes.length > 0) lines.push(`备注：${readNotes.join(';')}`);
      return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
    },
  );
}
