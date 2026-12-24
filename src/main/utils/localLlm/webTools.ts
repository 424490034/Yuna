/**
 * 内置网页工具：web_search（DuckDuckGo / Brave / SearXNG）与 fetch_url（网页转文本）。
 * fetch_url 默认只打开公网地址：每次解析出的地址与每次重定向都会检查，避免被页面引到本机或内网。
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import {
  formatResults,
  type WebSearchResult,
  type WebToolSettings,
} from '../../../shared/localLlm/web';
import { decodeEntities, htmlTitle, htmlToText } from './webHtml';

// 工具定义
export const WEB_TOOL_DEFS = [
  {
    name: 'web_search',
    description:
      'Search the web. Returns titles, addresses and short snippets; read a page with fetch_url. ' +
      'Write a short query of key words, as you would type it into a search engine.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for.' },
        count: { type: 'integer', description: 'How many results (default 8, at most 20).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'fetch_url',
    description:
      'Read a web page (or a plain text or JSON address) as text. Long pages come in parts: the result says the offset to ask for next.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The full http:// or https:// address.' },
        offset: { type: 'integer', description: 'Character to start from, for the next part of a long page (default 0).' },
        max_chars: { type: 'integer', description: 'How many characters to return (default 12000, at most 20000).' },
      },
      required: ['url'],
    },
  },
];

// 限制
const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LocalLlm';

// 是否非公网地址
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x);
  }
  return true;
}

// DNS 解析函数类型
type Lookup = (
  host: string,
  opts: { all: true },
  cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

// 网页工具依赖
export interface WebToolDeps {
  settings: () => WebToolSettings;
  braveKey: () => string | null;
  fetch?: typeof fetch;
  lookup?: Lookup;
  request?: typeof http.request;
}

// 读取到的页面
export interface FetchedPage {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

// 网页工具错误
class WebError extends Error {}

// 一次 GET，跟随重定向并检查地址
export function fetchPage(
  url: string,
  deps: WebToolDeps,
  signal?: AbortSignal,
  redirects = 0,
): Promise<FetchedPage> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return Promise.reject(new WebError(`"${url}" 不是网页地址。`));
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return Promise.reject(new WebError('只能读取 http:// 或 https:// 地址。'));
  }
  if (u.username || u.password) {
    return Promise.reject(new WebError('不读取带用户名或密码的地址。'));
  }
  const allowLocal = deps.settings().allowLocal;
  const baseLookup: Lookup = deps.lookup ?? ((h, o, cb) => dnsLookup(h, o, cb));
  const guarded = (
    host: string,
    opts: unknown,
    cb: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
  ): void => {
    const all = !!(opts as { all?: boolean } | undefined)?.all;
    baseLookup(host, { all: true }, (err, addresses) => {
      if (err) return cb(err, all ? [] : '', 0);
      const bad = addresses.find((a) => isPrivateAddress(a.address));
      if (!allowLocal && (bad || addresses.length === 0)) {
        return cb(
          Object.assign(
            new WebError(`${host} 在本机或内网，fetch_url 默认不打开（可在网页工具设置里允许）。`),
            { code: 'EBLOCKED' },
          ),
          all ? [] : '',
          0,
        );
      }
      if (all) cb(null, addresses);
      else cb(null, addresses[0].address, addresses[0].family);
    });
  };
  const literal = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(literal) && !allowLocal && isPrivateAddress(literal)) {
    return Promise.reject(new WebError(`${u.hostname} 在本机或内网，fetch_url 默认不打开。`));
  }
  const request = deps.request ?? (u.protocol === 'https:' ? https.request : http.request);
  return new Promise<FetchedPage>((resolve, reject) => {
    const req = request(
      u,
      {
        method: 'GET',
        lookup: guarded as never,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
        },
        signal,
        timeout: TIMEOUT_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location) {
          res.resume();
          if (redirects >= MAX_REDIRECTS) return reject(new WebError('重定向次数太多。'));
          let next: string;
          try {
            next = new URL(location, u).toString();
          } catch {
            return reject(new WebError('重定向到了无效地址。'));
          }
          fetchPage(next, deps, signal, redirects + 1).then(resolve, reject);
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BYTES) {
            res.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on('close', () => {
          const buf = Buffer.concat(chunks);
          const contentType = String(res.headers['content-type'] ?? '');
          const charset = /charset=([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase();
          let body: string;
          try {
            body = new TextDecoder(charset && charset !== 'utf8' ? charset : 'utf-8').decode(buf);
          } catch {
            body = buf.toString('utf8');
          }
          resolve({ url: u.toString(), status, contentType, body });
        });
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new WebError('页面 20 秒内没有响应。')));
    req.on('error', reject);
    req.end();
  });
}

// 取整数并夹取范围
const clampInt = (v: unknown, def: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v))) : def;

// fetch_url：页面文本的一部分
export async function fetchUrlTool(
  args: Record<string, unknown>,
  deps: WebToolDeps,
  signal?: AbortSignal,
): Promise<{ text: string; isError: boolean }> {
  const url = typeof args.url === 'string' ? args.url.trim() : '';
  if (!url) return { text: 'Give the address to read in url.', isError: true };
  let page: FetchedPage;
  try {
    page = await fetchPage(url, deps, signal);
  } catch (e) {
    return { text: `Could not read ${url}: ${(e as Error).message}`, isError: true };
  }
  const ct = page.contentType.toLowerCase();
  if (ct && !/text\/|json|xml|javascript/.test(ct)) {
    return { text: `${page.url} is ${page.contentType.split(';')[0]}, not text, so it was not read.`, isError: true };
  }
  const isHtml = /html/.test(ct) || (!ct && /<html|<body/i.test(page.body.slice(0, 2000)));
  const title = isHtml ? htmlTitle(page.body) : '';
  const text = isHtml ? htmlToText(page.body) : page.body;
  const offset = clampInt(args.offset, 0, 0, Math.max(0, text.length));
  const max = clampInt(args.max_chars, 12000, 500, 20000);
  const part = text.slice(offset, offset + max);
  const end = offset + part.length;
  const head = [
    `${title ? `${title}\n` : ''}${page.url}${page.status >= 400 ? ` (HTTP ${page.status})` : ''}`,
    `Characters ${offset.toLocaleString('en-US')}–${end.toLocaleString('en-US')} of ${text.length.toLocaleString('en-US')}.`,
  ];
  const tail = end < text.length ? `\n\n[More: call fetch_url with offset ${end}.]` : '';
  return { text: `${head.join('\n')}\n\n${part || '(no text)'}${tail}`, isError: page.status >= 400 };
}

// 解析 DuckDuckGo HTML 结果页
export function parseDuckDuckGo(html: string, count: number): WebSearchResult[] {
  const out: WebSearchResult[] = [];
  const blocks = html.split(/(?=<div[^>]+class="[^"]*\bresult\b[^"]*")/i).filter((b) => /^<div/i.test(b));
  for (const b of blocks) {
    if (/^<div[^>]+class="[^"]*result--ad\b/i.test(b)) continue;
    const a = b.match(/<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    let href = decodeEntities(a[1]);
    const uddg = href.match(/[?&]uddg=([^&]+)/);
    if (uddg) href = decodeURIComponent(uddg[1]);
    if (href.startsWith('//')) href = `https:${href}`;
    if (!/^https?:\/\//.test(href)) continue;
    const snip = b.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(a|div|td)>/i);
    const clean = (s: string): string => decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    out.push({ title: clean(a[2]), url: href, snippet: snip ? clean(snip[1]) : '' });
    if (out.length >= count) break;
  }
  return out;
}

// 搜索网页
export async function searchWeb(
  query: string,
  count: number,
  deps: WebToolDeps,
  signal?: AbortSignal,
): Promise<WebSearchResult[]> {
  const s = deps.settings();
  const f = deps.fetch ?? fetch;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  if (s.provider === 'brave') {
    const key = deps.braveKey();
    if (!key) throw new WebError('No Brave Search key is saved.');
    const res = await f(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`,
      { headers: { Accept: 'application/json', 'X-Subscription-Token': key }, signal: sig },
    );
    if (!res.ok) throw new WebError(res.status === 401 || res.status === 403 ? 'Brave Search refused the key.' : `Brave Search answered HTTP ${res.status}.`);
    const j = (await res.json()) as { web?: { results?: { title?: string; url?: string; description?: string }[] } };
    return (j.web?.results ?? [])
      .slice(0, count)
      .map((r) => ({
        title: decodeEntities((r.title ?? '').replace(/<[^>]+>/g, '')),
        url: r.url ?? '',
        snippet: decodeEntities((r.description ?? '').replace(/<[^>]+>/g, '')),
      }))
      .filter((r) => r.url);
  }
  if (s.provider === 'searxng') {
    const base = s.searxngUrl.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) throw new WebError('Set the address of your SearXNG instance.');
    const res = await f(`${base}/search?q=${encodeURIComponent(query)}&format=json`, {
      headers: { Accept: 'application/json' },
      signal: sig,
    });
    if (!res.ok) throw new WebError(`SearXNG answered HTTP ${res.status}.`);
    const j = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
    return (j.results ?? [])
      .slice(0, count)
      .map((r) => ({ title: r.title ?? '', url: r.url ?? '', snippet: r.content ?? '' }))
      .filter((r) => r.url);
  }
  const res = await f('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
    body: `q=${encodeURIComponent(query)}`,
    signal: sig,
  });
  if (!res.ok) throw new WebError(`DuckDuckGo answered HTTP ${res.status}.`);
  const html = await res.text();
  const results = parseDuckDuckGo(html, count);
  if (results.length === 0 && /anomaly|captcha|challenge/i.test(html)) {
    throw new WebError('DuckDuckGo asked for a check that a program cannot pass.');
  }
  return results;
}

// web_search：结果转文本
export async function webSearchTool(
  args: Record<string, unknown>,
  deps: WebToolDeps,
  signal?: AbortSignal,
): Promise<{ text: string; isError: boolean }> {
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  if (!query) return { text: 'Give what to search for in query.', isError: true };
  const count = clampInt(args.count, 8, 1, 20);
  try {
    return { text: formatResults(query, await searchWeb(query, count, deps, signal)), isError: false };
  } catch (e) {
    return { text: `The search failed: ${(e as Error).message}`, isError: true };
  }
}

// 运行一个网页工具；名字不是网页工具时返回 null
export function runWebTool(
  name: string,
  args: Record<string, unknown>,
  deps: WebToolDeps | undefined,
  signal?: AbortSignal,
): Promise<{ text: string; isError: boolean }> | null {
  if (name !== 'web_search' && name !== 'fetch_url') return null;
  if (!deps || !deps.settings().enabled) {
    return Promise.resolve({ text: 'The web tools are off.', isError: true });
  }
  return name === 'web_search'
    ? webSearchTool(args, deps, signal)
    : fetchUrlTool(args, deps, signal);
}
