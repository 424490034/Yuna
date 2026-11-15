import type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginDefinition,
  DownloadPluginManifest,
} from '../types';

/** 默认最大解析链接数 */
const DEFAULT_MAX_LINKS = 32;

/** 单次解析上限 */
const HARD_MAX_LINKS = 64;

/** 页面请求超时（毫秒），需小于插件钩子超时 */
const REQUEST_TIMEOUT_MS = 1200;

/** 媒体资源扩展名 */
const MEDIA_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'mkv',
  'webm',
  'mov',
  'avi',
  'flv',
  'ts',
  'm3u8',
  'mpd',
  'mp3',
  'm4a',
  'aac',
  'flac',
  'wav',
  'ogg',
  'opus',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
]);

/** 页面抓取插件清单 */
export const pageScraperManifest: DownloadPluginManifest = {
  id: 'builtin.page-scraper',
  name: '页面资源解析',
  version: '1.0.0',
  description:
    '提交网页地址时解析页面内的视频、音频、图片与下载链接，默认关闭',
  author: 'Yuna',
  builtin: true,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log', 'i18n', 'http'],
  config: [
    {
      key: 'mode',
      label: '解析模式',
      description: '关闭、仅媒体资源或全部链接',
      type: 'select',
      defaultValue: 'off',
      options: [
        { label: '关闭', value: 'off' },
        { label: '仅媒体', value: 'media' },
        { label: '全部链接', value: 'all' },
      ],
    },
    {
      key: 'maxLinks',
      label: '最大链接数',
      description: '单次页面解析最多返回的链接数量',
      type: 'number',
      defaultValue: DEFAULT_MAX_LINKS,
      min: 1,
      max: HARD_MAX_LINKS,
    },
  ],
};

/** 链接解析模式 */
type ScrapeMode = 'off' | 'media' | 'all';

/**
 * 读取解析模式
 * @param value 配置值
 * @returns 解析模式
 */
const readMode = (value: unknown): ScrapeMode => {
  if (value === 'media' || value === 'all') {
    return value;
  }
  return 'off';
};

/**
 * 读取最大链接数
 * @param value 配置值
 * @returns 合法上限
 */
const readMaxLinks = (value: unknown): number => {
  const parsed = typeof value === 'number' ? Math.floor(value) : DEFAULT_MAX_LINKS;
  return Math.min(HARD_MAX_LINKS, Math.max(1, parsed));
};

/**
 * 解码常见 HTML 实体
 * @param value 原始文本
 * @returns 解码文本
 */
const decodeEntities = (value: string): string =>
  value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');

/**
 * 提取属性链接
 * @param html 页面文本
 * @returns 原始链接列表
 */
const extractAttributeLinks = (html: string): string[] => {
  const found: string[] = [];
  const pattern =
    /\b(?:src|href|data-src|data-url)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
  for (const match of html.matchAll(pattern)) {
    const value = match[1] ?? match[2] ?? match[3] ?? '';
    if (value) {
      found.push(value);
    }
  }
  return found;
};

/**
 * 提取社交卡片媒体链接
 * @param html 页面文本
 * @returns 原始链接列表
 */
const extractMetaLinks = (html: string): string[] => {
  const found: string[] = [];
  const metaPattern = /<meta\b[^>]*>/gi;
  for (const tag of html.matchAll(metaPattern)) {
    const text = tag[0];
    if (!/(?:og:video|og:audio|twitter:player:stream)/i.test(text)) {
      continue;
    }
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(text);
    const value = content?.[1] ?? content?.[2] ?? '';
    if (value) {
      found.push(value);
    }
  }
  return found;
};

/**
 * 判断地址是否指向媒体文件
 * @param url 地址
 * @returns 是否为媒体
 */
const isMediaUrl = (url: URL): boolean => {
  const segment = url.pathname.split('/').pop() ?? '';
  const dot = segment.lastIndexOf('.');
  if (dot < 0) {
    return false;
  }
  return MEDIA_EXTENSIONS.has(segment.slice(dot + 1).toLowerCase());
};

/**
 * 解析并规范化链接
 * @param rawLinks 原始链接
 * @param pageUrl 页面地址
 * @param mode 解析模式
 * @param maxLinks 最大数量
 * @returns 规范化链接
 */
const resolveLinks = (
  rawLinks: string[],
  pageUrl: string,
  mode: ScrapeMode,
  maxLinks: number,
): string[] => {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawLinks) {
    const value = decodeEntities(raw.trim());
    if (
      !value ||
      value.startsWith('#') ||
      /^(javascript|data|blob|mailto|tel):/i.test(value)
    ) {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(value, pageUrl);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      continue;
    }
    if (mode === 'media' && !isMediaUrl(parsed)) {
      continue;
    }
    parsed.hash = '';
    const normalized = parsed.toString();
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= maxLinks) {
      break;
    }
  }
  return result;
};

/**
 * 判断响应是否为 HTML 页面
 * @param contentType 响应头
 * @param body 响应文本
 * @returns 是否为页面
 */
const isHtmlResponse = (contentType: string, body: string): boolean =>
  /text\/html|application\/xhtml\+xml/i.test(contentType) ||
  /<html[\s>]/i.test(body.slice(0, 4096));

/**
 * 页面资源解析钩子
 * @param context 下载请求
 * @param api 插件接口
 * @returns 链接改写结果
 */
const beforeCreate = async (
  context: BeforeCreatePluginRequest,
  api: DownloadPluginApi,
): Promise<BeforeCreatePluginEffects | void> => {
  const mode = readMode(api.config.mode);
  if (
    mode === 'off' ||
    context.taskType !== 'uri' ||
    context.uris.length !== 1
  ) {
    return;
  }
  const pageUrl = context.uris[0];
  let parsedPage: URL;
  try {
    parsedPage = new URL(pageUrl);
    if (parsedPage.protocol !== 'http:' && parsedPage.protocol !== 'https:') {
      return;
    }
  } catch {
    return;
  }
  if (isMediaUrl(parsedPage)) {
    return;
  }
  const http = api.capabilities.http;
  if (!http) {
    api.capabilities.log?.warn(
      api.capabilities.i18n?.t('plugin.pageScraper.unavailable') ??
        '页面解析需要 HTTP 权限',
    );
    return;
  }
  try {
    const response = await http.request({
      url: pageUrl,
      method: 'GET',
      headers: { ...(context.headers ?? {}), accept: 'text/html,*/*;q=0.8' },
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
    if (response.status < 200 || response.status >= 300) {
      return;
    }
    if (!isHtmlResponse(response.headers['content-type'] ?? '', response.body)) {
      return;
    }
    const links = resolveLinks(
      [...extractMetaLinks(response.body), ...extractAttributeLinks(response.body)],
      pageUrl,
      mode,
      readMaxLinks(api.config.maxLinks),
    );
    if (links.length === 0) {
      api.capabilities.log?.info(
        api.capabilities.i18n?.t('plugin.pageScraper.empty') ??
          '页面未找到可下载资源',
      );
      return;
    }
    api.capabilities.log?.info(
      api.capabilities.i18n?.t('plugin.pageScraper.applied', {
        count: links.length,
      }) ?? `页面解析出 ${links.length} 个链接`,
    );
    return { uris: links, outs: [] };
  } catch (error) {
    api.capabilities.log?.warn(
      api.capabilities.i18n?.t('plugin.pageScraper.failed', {
        reason: error instanceof Error ? error.message : String(error),
      }) ?? '页面资源解析失败',
    );
    return;
  }
};

/** 页面资源解析插件 */
export const pageScraperPlugin: DownloadPluginDefinition = {
  manifest: pageScraperManifest,
  beforeCreate,
};
