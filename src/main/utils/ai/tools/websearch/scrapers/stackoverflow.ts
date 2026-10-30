// info Stack Overflow 问题页抓取器(Stack Exchange API 2.3)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asNumber, asString, decodeHtmlSnippet, finalizeContent, fetchJson } from './utils';

// info 独立 SE 站点域名到 API site 参数映射
const STANDALONE_SITES: Record<string, string> = {
  'stackoverflow.com': 'stackoverflow',
  'superuser.com': 'superuser',
  'serverfault.com': 'serverfault',
  'askubuntu.com': 'askubuntu',
};

// info 问题条目结构(仅取需要字段)
interface SeQuestion {
  title?: unknown;
  body?: unknown;
  score?: unknown;
  answer_count?: unknown;
  is_answered?: unknown;
  tags?: unknown;
  owner?: { display_name?: unknown };
}

// info 回答条目结构(仅取需要字段)
interface SeAnswer {
  body?: unknown;
  score?: unknown;
  is_accepted?: unknown;
  owner?: { display_name?: unknown };
}

// info API 包装结构
interface SeResponse {
  items?: unknown;
}

// info 从主机名解析 API site 参数(非 SE 站点返回 null)
function resolveSiteParam(hostname: string): string | null {
  const host = hostname.replace(/^www\./, '');
  if (STANDALONE_SITES[host]) return STANDALONE_SITES[host];
  const seMatch = host.match(/^([a-z0-9-]+)\.stackexchange\.com$/);
  return seMatch ? seMatch[1] : null;
}

// info 从 URL 提取问题 ID(/questions/12345/...)
function extractQuestionTarget(
  url: string,
): { site: string; questionId: string } | null {
  try {
    const parsed = new URL(url);
    const site = resolveSiteParam(parsed.hostname);
    if (!site) return null;
    const match = parsed.pathname.match(/\/questions\/(\d+)/);
    if (!match) return null;
    return { site, questionId: match[1] };
  } catch {
    return null;
  }
}

// info 抓取问题与回答并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 问题定位失败即失败
  const target = extractQuestionTarget(url);
  if (!target) throw new Error(`无法从 URL 解析 Stack Exchange 问题: ${url}`);
  const { site, questionId } = target;

  // info 公共查询参数(withbody 过滤返回正文)
  const baseQuery = `order=desc&sort=votes&site=${site}&filter=withbody`;

  // info 请求问题
  const questions = await fetchJson<SeResponse>(
    `https://api.stackexchange.com/2.3/questions/${questionId}?${baseQuery}`,
    opts,
  );
  const list = Array.isArray(questions.items) ? (questions.items as SeQuestion[]) : [];
  const question = list[0];
  if (!question) throw new Error(`Stack Exchange API 未返回问题: ${questionId}`);

  // info 组装问题部分
  const title = asString(question.title) || `问题 ${questionId}`;
  let md = `# ${title}\n\n`;
  md += `**分数:** ${asNumber(question.score)} · **回答数:** ${asNumber(question.answer_count)}`;
  md += question.is_answered === true ? '(已解决)\n' : '\n';
  const tags = Array.isArray(question.tags)
    ? question.tags.filter((t): t is string => typeof t === 'string')
    : [];
  if (tags.length) md += `**标签:** ${tags.join(', ')}\n`;
  md += `\n## 问题\n\n${decodeHtmlSnippet(asString(question.body))}\n`;

  // info 请求回答(失败降级为无回答)
  try {
    const answers = await fetchJson<SeResponse>(
      `https://api.stackexchange.com/2.3/questions/${questionId}/answers?${baseQuery}`,
      opts,
    );
    const answerList = Array.isArray(answers.items) ? (answers.items as SeAnswer[]) : [];
    if (answerList.length) {
      md += `\n## 回答\n\n`;
      for (const answer of answerList.slice(0, 5)) {
        const accepted = answer.is_accepted === true ? '(已采纳)' : '';
        md += `### 分数 ${asNumber(answer.score)} ${accepted} · by ${asString(answer.owner?.display_name)}\n\n`;
        md += `${decodeHtmlSnippet(asString(answer.body))}\n\n---\n\n`;
      }
    }
  } catch {
    // info 回答获取失败不阻塞问题输出
  }

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info Stack Overflow 抓取器实例
export const stackOverflowScraper: Scraper = {
  id: 'stackoverflow',
  hosts: ['stackoverflow.com', 'stackexchange.com', 'superuser.com', 'serverfault.com', 'askubuntu.com'],
  scrape,
};

// info 供测试使用的定位解析函数
export const parseStackExchangeTarget = extractQuestionTarget;
