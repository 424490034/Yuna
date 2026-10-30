// info 精选站点抓取器共享类型定义

// info 最小 HTTP 响应接口(屏蔽底层 fetch 差异,便于测试注入)
export interface ScrapeHttpResponse {
  // info 是否 2xx 成功
  ok: boolean;
  // info HTTP 状态码
  status: number;
  // info 响应头读取器(仅 content-length 预检用)
  headers: { get(name: string): string | null };
  // info 读取响应文本
  text: () => Promise<string>;
}

// info 可注入的 fetch 实现签名
export type FetchImpl = (
  url: string,
  init: { signal?: AbortSignal; headers: Record<string, string> },
) => Promise<ScrapeHttpResponse>;

// info 抓取选项(超时/中止/注入实现/附加请求头)
export interface ScrapeOptions {
  // info 外部中止信号
  signal?: AbortSignal;
  // info 单次抓取超时(毫秒)
  timeoutMs?: number;
  // info 自定义 fetch 实现(测试注入,生产走默认实现)
  fetchImpl?: FetchImpl;
  // info 附加请求头(如 Accept)
  headers?: Record<string, string>;
}

// info 单页抓取结果
export interface ScrapeResult {
  // info 页面标题
  title: string;
  // info 原始 URL
  url: string;
  // info 正文(markdown 或纯文本)
  content: string;
  // info 抓取时间(ISO 字符串)
  fetchedAt: string;
}

// info 抓取失败记录
export interface ScrapeFailure {
  // info 原始 URL
  url: string;
  // info 失败原因
  error: string;
}

// info 站点抓取器接口
export interface Scraper {
  // info 抓取器唯一标识
  id: string;
  // info 匹配的域名后缀列表(小写,不含 www 前缀)
  hosts: string[];
  // info 抓取并解析单个 URL
  scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult>;
}
