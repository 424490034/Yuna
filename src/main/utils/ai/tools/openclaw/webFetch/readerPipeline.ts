/**
 * reader 管线装配：把站点规则、Readability、Firecrawl、基础清洗和纯文本串成回退链
 */
import {
  runReaderChain,
  type ReaderCandidate,
  type ReaderChainResult,
  type ReaderExtractor,
} from './readerChainCore';
import { extractReadabilityOnly } from './readabilityCore';
import { applySiteReader } from './siteReadersCore';
import { htmlToMarkdownFidelity } from './htmlMarkdownFidelity';
import {
  extractBasicHtmlContent,
  markdownToText,
  type ExtractMode,
} from '../utils/webFetchUtils';

// Firecrawl 提取回调（signal 用于预算到期时中止真实请求）
export type FirecrawlReader = (signal?: AbortSignal) => Promise<{
  text: string;
  title?: string;
  warning?: string;
} | null>;

// 管线入参
export interface ReaderPipelineParams {
  url: string;
  html: string;
  extractMode: ExtractMode;
  readabilityEnabled: boolean;
  firecrawlEnabled: boolean;
  siteReadersEnabled: boolean;
  firecrawl?: FirecrawlReader;
  // 整条链总预算（毫秒）
  overallTimeoutMs?: number;
  // 远端提取器单级预算（毫秒）
  remoteTimeoutMs?: number;
  // 整页保真渲染开关（默认开启）
  fullPage?: boolean;
}

// 站点规则提取器
function createSiteExtractor(): ReaderExtractor {
  return async (context) => {
    const result = applySiteReader({ url: context.url, html: context.html });
    if (!result) {
      return null;
    }
    const candidate: ReaderCandidate = {
      method: 'site',
      text: result.text,
      title: result.title,
    };
    return candidate;
  };
}

// Readability 提取器
function createReadabilityExtractor(): ReaderExtractor {
  return async (context) => {
    const result = await extractReadabilityOnly({
      html: context.html,
      url: context.url,
      extractMode: context.extractMode,
    });
    return result ? { method: 'readability', ...result } : null;
  };
}

// 基础 HTML 清洗提取器
function createBasicExtractor(): ReaderExtractor {
  return async (context) => {
    const result = await extractBasicHtmlContent({
      html: context.html,
      extractMode: context.extractMode,
    });
    return result ? { method: 'basic', ...result } : null;
  };
}

// 原文转纯文本提取器（整页保真渲染）
function createPlainExtractor(): ReaderExtractor {
  return async (context) => {
    const rendered = await htmlToMarkdownFidelity(context.html);
    const text =
      context.extractMode === 'text' ? markdownToText(rendered.text) : rendered.text;
    return { method: 'plain', text, title: rendered.title };
  };
}

// 整页保真提取器：不裁剪主内容，按整页渲染公式/表格/代码
function createFullPageExtractor(): ReaderExtractor {
  return async (context) => {
    const rendered = await htmlToMarkdownFidelity(context.html);
    const text =
      context.extractMode === 'text' ? markdownToText(rendered.text) : rendered.text;
    return text.trim() ? { method: 'fullpage', text, title: rendered.title } : null;
  };
}

// Firecrawl 提取器
function createFirecrawlExtractor(firecrawl: FirecrawlReader): ReaderExtractor {
  return async (context) => {
    const result = await firecrawl(context.signal);
    return result ? { method: 'firecrawl', ...result } : null;
  };
}

// 本地 reader 管线入参（无远端提取器）
export interface LocalReaderPipelineParams {
  url: string;
  html: string;
  extractMode: ExtractMode;
  readabilityEnabled: boolean;
  siteReadersEnabled: boolean;
  // 流式提取已得到的正文，作为基础清洗级复用，避免整页重复解析
  streamText?: string;
  // 流式提取标题
  streamTitle?: string;
  // 整页保真渲染开关（默认开启）
  fullPage?: boolean;
}

// 用流式正文代替整页清洗提取器
function createStreamBackedBasicExtractor(
  streamText: string,
  streamTitle: string | undefined,
): ReaderExtractor {
  return async (): Promise<ReaderCandidate> => ({
    method: 'basic',
    text: streamText,
    ...(streamTitle ? { title: streamTitle } : {}),
  });
}

// 执行纯本地 reader 管线（站点规则 → Readability → 基础清洗 → 纯文本）
export async function extractWithLocalReaderChain(
  params: LocalReaderPipelineParams,
): Promise<ReaderChainResult> {
  const streamText = params.streamText?.trim();
  return runReaderChain(
    {
      url: params.url,
      html: params.html,
      extractMode: params.extractMode,
      siteReadersEnabled: params.siteReadersEnabled,
      readabilityEnabled: params.readabilityEnabled,
      firecrawlEnabled: false,
      fullPage: params.fullPage ?? true,
    },
    {
      site: createSiteExtractor(),
      readability: createReadabilityExtractor(),
      firecrawl: undefined,
      fullpage: createFullPageExtractor(),
      basic: streamText
        ? createStreamBackedBasicExtractor(streamText, params.streamTitle)
        : createBasicExtractor(),
      plain: createPlainExtractor(),
    },
  );
}

// 执行完整 reader 管线
export async function extractWithReaderChain(
  params: ReaderPipelineParams,
): Promise<ReaderChainResult> {
  return runReaderChain(
    {
      url: params.url,
      html: params.html,
      extractMode: params.extractMode,
      siteReadersEnabled: params.siteReadersEnabled,
      readabilityEnabled: params.readabilityEnabled,
      firecrawlEnabled: params.firecrawlEnabled,
      fullPage: params.fullPage ?? true,
      overallTimeoutMs: params.overallTimeoutMs,
      remoteTimeoutMs: params.remoteTimeoutMs,
    },
    {
      site: createSiteExtractor(),
      readability: createReadabilityExtractor(),
      firecrawl:
        params.firecrawlEnabled && params.firecrawl
          ? createFirecrawlExtractor(params.firecrawl)
          : undefined,
      fullpage: createFullPageExtractor(),
      basic: createBasicExtractor(),
      plain: createPlainExtractor(),
    },
  );
}
