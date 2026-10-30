// info YouTube 视频抓取器(oEmbed 公开接口,无 key)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info YouTube 域名
const HOSTS = ['youtube.com', 'youtu.be'];

// info oEmbed 返回结构(仅取需要字段)
interface OembedResponse {
  title?: unknown;
  author_name?: unknown;
  author_url?: unknown;
  thumbnail_url?: unknown;
}

// info 从 URL 提取视频 ID(标准页/embed/shorts/youtu.be)
function extractVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').replace(/^m\./, '');

    // info youtu.be 短链
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }

    // info youtube.com 形态
    if (host === 'youtube.com') {
      // info watch?v=xxx
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v');
        return v && /^[\w-]{11}$/.test(v) ? v : null;
      }
      // info /embed/xxx 或 /shorts/xxx 或 /live/xxx
      const match = parsed.pathname.match(/^\/(embed|shorts|live)\/([\w-]{11})/);
      if (match) return match[2];
    }
    return null;
  } catch {
    return null;
  }
}

// info 抓取视频元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 视频 ID 提取失败即失败
  const videoId = extractVideoId(url);
  if (!videoId) throw new Error(`无法从 URL 解析 YouTube 视频: ${url}`);

  // info 请求 oEmbed 元数据(失败降级 noembed)
  let meta: OembedResponse;
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    meta = await fetchJson<OembedResponse>(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
      opts,
    );
  } catch {
    meta = await fetchJson<OembedResponse>(
      `https://noembed.com/embed?url=${encodeURIComponent(watchUrl)}`,
      opts,
    );
  }

  // info 组装 markdown 输出(标题缺失时降级)
  const title = asString(meta.title) || `YouTube 视频 ${videoId}`;
  let md = `# ${title}\n\n`;
  md += `**视频 ID:** ${videoId}\n`;
  md += `**观看链接:** ${watchUrl}\n`;
  md += boldField('频道', asString(meta.author_name));
  md += boldField('频道链接', asString(meta.author_url));
  md += boldField('封面', asString(meta.thumbnail_url));
  md += '\n(字幕与播放统计需要登录态,本工具仅返回公开元数据)\n';

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info YouTube 抓取器实例
export const youtubeScraper: Scraper = {
  id: 'youtube',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的视频 ID 提取函数
export const extractYouTubeVideoId = extractVideoId;
