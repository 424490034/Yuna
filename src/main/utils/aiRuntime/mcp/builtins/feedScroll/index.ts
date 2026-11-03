// info FeedScroll 内置 MCP Server（裁剪版）
// info 内容聚合工具族（11 源拉取/正文读取/图片落盘/浏览历史），核心实现 vendor 自
// info dsh-feed-scroll（MIT，vendor/ 目录原样保留；第三方声明见 THIRD_PARTY_NOTICES.md）
// info 裁剪：剔除 feed_share（依赖 dsh-qqbot 发送白名单）与 feed_watch（依赖 agent.followup
// info 与 qqbot 会话保活补丁）——二者在 yuna IDE 内核无对应宿主面
// info 保留工具：feed_scroll / feed_read / grab_image / feed_history（纯能力，无 qqbot 依赖）
// info 状态目录：yuna userData 下托管（vendor 默认 ~/.dsh/feed-scroll 由配置覆盖）
// info sharp：vendor loadSharp 按 dsh profiles 目录发现，在 yuna 内落空时优雅降级（WebP 不转码，
// info 其余能力不受影响）；不做 vendor 改动

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import path from 'node:path';
import { aiLogger } from '../../../../logger';

// info yuna 托管的状态/媒体目录（userData/feed-scroll 与 userData/feed-scroll/media）
function resolveYunaDirs(): { stateDir: string; mediaDir: string } {
  const base = path.join(process.cwd(), '.yuna-feed-scroll');
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { app } = require('electron') as typeof import('electron');
    const root = path.join(app.getPath('userData'), 'feed-scroll');
    return { stateDir: root, mediaDir: path.join(root, 'media') };
  } catch {
    return { stateDir: base, mediaDir: path.join(base, 'media') };
  }
}

// info 已加载 vendor 模块缓存（模块图一次性解析）
let vendorModules: {
  store: typeof import('./vendor/store.js');
  sources: typeof import('./vendor/sources.js');
  read: typeof import('./vendor/read.js');
  card: typeof import('./vendor/card.js');
  grab: typeof import('./vendor/grab.js');
  text: typeof import('./vendor/text.js');
} | null = null;

// info 惰性加载全部 vendor 模块（首次工具调用时解析）
async function loadVendor() {
  if (vendorModules) return vendorModules;
  const [store, sources, read, card, grab, text] = await Promise.all([
    import('./vendor/store.js'),
    import('./vendor/sources.js'),
    import('./vendor/read.js'),
    import('./vendor/card.js'),
    import('./vendor/grab.js'),
    import('./vendor/text.js'),
  ]);
  vendorModules = { store, sources, read, card, grab, text };
  return vendorModules;
}

/**
 * 创建内容聚合内置 MCP Server（裁剪版：4 工具）
 * @returns MCP server 实例（registry 经 InMemory transport 挂载）
 */
export function createFeedScrollServer(): McpServer {
  const server = new McpServer(
    { name: 'feed-scroll', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  // info feed_scroll：刷内容（自动跳过已读 + 兴趣画像加权）
  server.tool(
    'feed_scroll',
    '刷内容：从 B站/知乎/掘金/贴吧/HackerNews/少数派/IT之家/GitHub 拉一批新的视频或贴文，自动跳过刷过的，并按兴趣画像排序。' +
      '刷视频用 bilibili-hot/bilibili-rank/bilibili-search（配 query）；逛论坛用 zhihu-hot/juejin/tieba-hot/hackernews/sspai/ithome；' +
      '看话题或 UP 主新投稿用 bilibili-search 配 query 与 sort=new。不填 source 即 auto 混合拉取。',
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
      const state = store.loadState(stateDir);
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
      if (result.items.length > 0) {
        store.markSeen(state, result.items.map((item: { id: string }) => item.id));
        store.rememberItems(state, result.items);
      }
      store.pruneState(state);
      store.saveState(stateDir, state);
      const lines: string[] = [];
      if (result.items.length === 0) {
        lines.push(
          `刷完了，没有新的可看（共 ${result.total} 条，其中 ${result.skippedSeen} 条之前刷过）。`,
          '换个源试试，或者传 include_seen=true 把刷过的也翻出来。',
        );
      } else {
        const labels = result.sources.join(' + ');
        lines.push(`刷到 ${result.items.length} 条（${labels || source}），已跳过刷过的 ${result.skippedSeen} 条：`, '');
        result.items.forEach((item: { id: string; title: string; sourceLabel: string; url: string }, index: number) => {
          lines.push(sources.describeItem(item, index));
          if (store.wasShared(state, item.id)) lines.push('   （这条之前分享过）');
        });
      }
      if (result.notes.length > 0) lines.push('', `备注：${result.notes.join(';')}`);
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    },
  );

  // info feed_read：读正文/热评/字幕/关键帧
  server.tool(
    'feed_read',
    '看内容：把一条视频/贴文里面读出来——正文、热评、字幕、B站关键帧图。想评论或总结一条内容之前先读它，别只凭标题下结论。' +
      'B站关键帧图为 10×10 雪碧图链接（返回 URL，可交视觉工具分析）；字幕多数视频需登录态，拿不到会明说；知乎不登录读不到正文。',
    {
      id: z.string().describe('feed_scroll 返回的 id（如 bilibili:BV1xx），或一条 http(s) 链接'),
      parts: z.string().optional().describe('要读哪几块，逗号分隔：text/comments/subtitles/frames；默认全读'),
      max_chars: z.number().int().min(100).max(4000).optional().describe('正文最多读多少字，默认 1200，上限 4000'),
    },
    async (args) => {
      const { store, sources, read, text } = await loadVendor();
      const { stateDir } = resolveYunaDirs();
      const state = store.loadState(stateDir);
      let item = store.findItem(state, args.id);
      const preNotes: string[] = [];
      if (!item && /^https?:\/\//i.test(String(args.id ?? '').trim())) {
        try {
          item = await sources.itemFromUrl(args.id);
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
          content: [{ type: 'text', text: `账本里找不到 ${args.id}。先 feed_scroll 刷一轮，或者直接传链接。` }],
        };
      }
      const parts = String(args.parts ?? '')
        .split(/[,，\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const { blocks, notes } = await read.readItem(item, { parts, maxChars: args.max_chars });
      notes.unshift(...preNotes);
      const lines: string[] = [`《${text.clip(item.title, 70)}》（${item.sourceLabel}）`, item.url, ''];
      if (blocks.length === 0) lines.push('（什么都没读到）');
      for (const block of blocks) {
        lines.push(`【${block.title}】`);
        for (const line of block.lines) lines.push(String(line));
        lines.push('');
      }
      if (notes.length > 0) lines.push(`备注：${notes.join(';')}`);
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    },
  );

  // info grab_image：图片直链落盘（Referer 推断 + 格式识别 + WebP 转码 + 缩放）
  server.tool(
    'grab_image',
    '把网上的一张图抓到本地：按图床带 Referer 下载（贴吧/B站/知乎没 Referer 会 403）、按魔数认格式、webp 转 jpg/png、超长边缩放，返回本地路径。' +
      '返回的路径可直接交给文件/图片类工具继续处理。默认缩到 300px 长边；照片/大图传 edge=1000；不缩传 edge=0。',
    {
      url: z.string().describe('图片直链（http/https）'),
      edge: z.number().int().min(0).optional().describe('长边目标像素，默认 300；0 = 不缩（webp 仍会转码）'),
      referer: z.string().optional().describe('覆盖自动推断的 Referer（默认按图床域名给）'),
    },
    async (args) => {
      const { grab } = await loadVendor();
      const { mediaDir } = resolveYunaDirs();
      try {
        const got = await grab.grabImage(args.url, {
          mediaDir,
          ...(args.edge === undefined ? {} : { edge: args.edge }),
          ...(args.referer ? { referer: args.referer } : {}),
        });
        const size = got.width && got.height ? `${got.width}×${got.height} · ` : '';
        const lines = [
          `抓到本地了：${got.path}`,
          `${size}${got.ext} · ${Math.max(1, Math.round(got.bytes / 1024))}KB${got.resized ? '（已缩小）' : ''}`,
        ];
        if (got.note) lines.push(`备注：${got.note}`);
        return { content: [{ type: 'text', text: lines.join('\n') }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text', text: `这张图没抓下来：${message}。换个链接或换一张候选再试。` }],
          isError: true,
        };
      }
    },
  );

  // info feed_history：浏览与分享记录 + 兴趣画像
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
      const state = store.loadState(stateDir);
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
        const recent = Object.values(state.recent as Record<string, { id: string; title: string; sourceLabel: string; url: string; at?: number }>)
          .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
          .filter((item) => !store.wasShared(state, item.id))
          .slice(0, limit);
        lines.push('', `刷过但没分享的（最近 ${recent.length} 条）：`);
        if (recent.length === 0) lines.push('  （没有）');
        for (const item of recent) {
          lines.push(`- ${text.clip(item.title, 50)} · ${item.sourceLabel} · ${text.humanAge(item.at)} · ${item.url}`);
        }
      }
      const tasteKeys = Object.keys(state.taste as Record<string, number>)
        .sort((a, b) => (state.taste as Record<string, number>)[b] - (state.taste as Record<string, number>)[a])
        .slice(0, 12);
      if (tasteKeys.length > 0) {
        lines.push('', `兴趣画像（权重最高的词）：${tasteKeys.join('、')}`);
      }
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    },
  );

  aiLogger.info('[FeedScroll] 内置内容聚合 MCP server 已创建（4 工具，裁剪版）');
  return server;
}
