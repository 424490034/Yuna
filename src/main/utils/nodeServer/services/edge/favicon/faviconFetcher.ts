import axios, { type AxiosResponse } from 'axios';
import type { FaviconFetchResult } from '../../../types/edge/faviconCache';
import {
  FAVICON_FETCH_TIMEOUT_MS,
  FAVICON_HTML_FETCH_MAX_BYTES,
  FAVICON_USER_AGENT,
} from './faviconConstants';
import {
  buildDefaultFaviconUrl,
  extractFaviconCandidates,
  parseManifest,
  pickBestFaviconUrl,
} from './faviconParser';
import { processDataUrl } from './faviconDataUrlProcessor';
import { processFaviconBuffer } from './faviconProcessor';
import { isUrlIpSafe, isUrlSafe } from './ssrfGuard';
import { sanitizeErrorForStorage } from './errorSanitizer';

// info 导出脱敏工具(供 service 层使用)
export { sanitizeErrorForStorage };

// info axios 通用请求配置
const createAxiosConfig = {
  // info HTML 抓取
  html: {
    timeout: FAVICON_FETCH_TIMEOUT_MS,
    maxContentLength: FAVICON_HTML_FETCH_MAX_BYTES,
    maxBodyLength: FAVICON_HTML_FETCH_MAX_BYTES,
    headers: {
      'User-Agent': FAVICON_USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml',
      // info 拒绝压缩(避免解压炸弹)
      'Accept-Encoding': 'identity',
    },
    maxRedirects: 3,
    validateStatus: (status: number) => status >= 200 && status < 300,
  },
  // info manifest 抓取
  manifest: {
    timeout: FAVICON_FETCH_TIMEOUT_MS,
    maxContentLength: FAVICON_HTML_FETCH_MAX_BYTES,
    maxBodyLength: FAVICON_HTML_FETCH_MAX_BYTES,
    headers: {
      'User-Agent': FAVICON_USER_AGENT,
      'Accept': 'application/manifest+json,application/json,*/*',
      'Accept-Encoding': 'identity',
    },
    maxRedirects: 3,
    validateStatus: (status: number) => status >= 200 && status < 300,
  },
  // info 图标二进制抓取
  binary: {
    timeout: FAVICON_FETCH_TIMEOUT_MS,
    maxContentLength: FAVICON_HTML_FETCH_MAX_BYTES,
    maxBodyLength: FAVICON_HTML_FETCH_MAX_BYTES,
    responseType: 'arraybuffer' as const,
    headers: {
      'User-Agent': FAVICON_USER_AGENT,
      'Accept': 'image/*,*/*;q=0.8',
      'Accept-Encoding': 'identity',
    },
    maxRedirects: 3,
    validateStatus: (status: number) => status >= 200 && status < 300,
  },
};

// info 抓取页面 HTML(入口已校验 SSRF,重定向每次再校验)
const fetchPageHtml = async (pageUrl: string, signal?: AbortSignal): Promise<string | null> => {
  try {
    const response: AxiosResponse<string> = await axios.get(pageUrl, {
      ...createAxiosConfig.html,
      responseType: 'text',
      signal,
      // info 重定向前校验目标 URL
      beforeRedirect: (options, responseDetails) => {
        const nextUrl = responseDetails?.headers?.location;
        if (nextUrl) {
          // info options.url 是重定向后的完整 URL(axios 已解析)
          const redirectTarget = String(options.url || nextUrl);
          if (!isUrlSafe(redirectTarget)) {
            // info 抛出错误中止重定向
            throw new Error('EDGE_FAVICON_URL_FORBIDDEN');
          }
        }
      },
    });

    if (typeof response.data !== 'string') {
      return null;
    }

    return response.data;
  } catch (error) {
    const message = (error as Error).message || '';
    if (message.includes('EDGE_FAVICON_URL_FORBIDDEN')) {
      return null;
    }
    return null;
  }
};

// info 抓取 manifest JSON
const fetchManifestJson = async (manifestUrl: string, signal?: AbortSignal): Promise<string | null> => {
  if (!isUrlSafe(manifestUrl)) {
    return null;
  }

  try {
    const response: AxiosResponse<string> = await axios.get(manifestUrl, {
      ...createAxiosConfig.manifest,
      responseType: 'text',
      signal,
      beforeRedirect: (options, responseDetails) => {
        const nextUrl = responseDetails?.headers?.location;
        if (nextUrl) {
          // info options.url 是重定向后的完整 URL(axios 已解析)
          const redirectTarget = String(options.url || nextUrl);
          if (!isUrlSafe(redirectTarget)) {
            throw new Error('EDGE_FAVICON_URL_FORBIDDEN');
          }
        }
      },
    });

    if (typeof response.data !== 'string') {
      return null;
    }

    return response.data;
  } catch {
    return null;
  }
};

// info 抓取图标二进制
const fetchFaviconBinary = async (params: {
  faviconUrl: string;
  signal?: AbortSignal;
}): Promise<FaviconFetchResult> => {
  const { faviconUrl, signal } = params;

  // info 双重校验:URL 字符串 + 实际 IP(防 DNS rebinding)
  const ipSafe = await isUrlIpSafe(faviconUrl);
  if (!ipSafe) {
    return {
      success: false,
      error: 'EDGE_FAVICON_URL_FORBIDDEN',
    };
  }

  try {
    const response: AxiosResponse<ArrayBuffer> = await axios.get(faviconUrl, {
      ...createAxiosConfig.binary,
      signal,
      beforeRedirect: (options, responseDetails) => {
        const nextUrl = responseDetails?.headers?.location;
        if (nextUrl) {
          // info options.url 是重定向后的完整 URL(axios 已解析)
          const redirectTarget = String(options.url || nextUrl);
          // info 重定向前字符串校验(快速失败)
          if (!isUrlSafe(redirectTarget)) {
            throw new Error('EDGE_FAVICON_URL_FORBIDDEN');
          }
        }
      },
    });

    const buffer = Buffer.from(response.data);
    const contentType = response.headers['content-type'] || '';
    const mimeType = String(contentType).split(';')[0].trim();

    // info 严格校验 Content-Type 必须是 image/*
    if (!mimeType.startsWith('image/')) {
      return { success: false, error: 'EDGE_FAVICON_INVALID_CONTENT_TYPE' };
    }

    return processFaviconBuffer({ buffer, mimeType });
  } catch (error) {
    const message = (error as Error).message || '';
    const safeCode = sanitizeErrorForStorage(message);

    return { success: false, error: safeCode };
  }
};

// info 探测 favicon URL(主入口)
export const detectFaviconUrl = async (params: {
  pageUrl: string;
  hintFaviconUrl?: string;
  signal?: AbortSignal;
}): Promise<string | null> => {
  const { pageUrl, hintFaviconUrl, signal } = params;

  // info 入口先做 SSRF 校验
  if (!isUrlSafe(pageUrl)) {
    return null;
  }

  // info 优先使用 hint(data URL 或可访问的 URL)
  if (hintFaviconUrl) {
    if (hintFaviconUrl.startsWith('data:')) {
      return hintFaviconUrl;
    }

    if (isUrlSafe(hintFaviconUrl)) {
      return hintFaviconUrl;
    }
  }

  // info 抓取页面 HTML 解析 link rel
  const html = await fetchPageHtml(pageUrl, signal);

  if (html) {
    const candidates = extractFaviconCandidates({ html, baseUrl: pageUrl });
    const bestUrl = pickBestFaviconUrl(candidates);

    if (bestUrl) {
      // info 若选中的是 data URL,直接返回
      if (bestUrl.startsWith('data:')) {
        return bestUrl;
      }

      if (isUrlSafe(bestUrl)) {
        return bestUrl;
      }
    }

    // info 从 linkedom 解析结果中查找 manifest(避免正则误匹配)
    const manifestCandidate = candidates.find((c) => c.rel === 'manifest');
    if (manifestCandidate) {
      try {
        const manifestUrl = manifestCandidate.url;
        if (isUrlSafe(manifestUrl)) {
          const manifestText = await fetchManifestJson(manifestUrl, signal);
          if (manifestText) {
            const manifestCandidates = parseManifest({ manifestText, manifestUrl });
            const manifestBest = pickBestFaviconUrl(manifestCandidates);
            if (manifestBest && (manifestBest.startsWith('data:') || isUrlSafe(manifestBest))) {
              return manifestBest;
            }
          }
        }
      } catch {
        // info manifest 解析失败忽略,继续兜底
      }
    }
  }

  // info 兜底:origin + /favicon.ico
  return buildDefaultFaviconUrl(pageUrl);
};

// info 抓取并处理 favicon(主入口)
export const fetchFavicon = async (params: {
  pageUrl: string;
  hintFaviconUrl?: string;
  signal?: AbortSignal;
}): Promise<FaviconFetchResult & { faviconUrl?: string }> => {
  const { signal } = params;
  const faviconUrl = await detectFaviconUrl(params);

  if (!faviconUrl) {
    return {
      success: false,
      error: 'EDGE_FAVICON_FETCH_FAILED',
    };
  }

  // info data URL 直接处理
  if (faviconUrl.startsWith('data:')) {
    const result = processDataUrl(faviconUrl);
    return {
      ...result,
      faviconUrl,
    };
  }

  // info HTTP URL 抓取二进制
  const result = await fetchFaviconBinary({ faviconUrl, signal });
  return {
    ...result,
    faviconUrl,
  };
};
