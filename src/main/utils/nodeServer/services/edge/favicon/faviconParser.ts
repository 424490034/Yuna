import { parseHTML } from 'linkedom';
import { FAVICON_REL_PRIORITY } from './faviconConstants';

// info 探测到的 favicon URL 候选项
export interface FaviconCandidate {
  // info 完整的 favicon URL(已绝对化)
  url: string;
  // info rel 属性值(用于优先级判断)
  rel: string;
  // info 优先级(数字越小优先级越高)
  priority: number;
  // info sizes 属性(原始字符串)
  sizes?: string;
}

// info 从 link 元素解析候选
const parseLinkElement = (
  element: HTMLLinkElement,
  baseUrl: string,
): FaviconCandidate | null => {
  const href = element.getAttribute('href');
  const rel = element.getAttribute('rel') || '';
  const sizes = element.getAttribute('sizes') || undefined;

  if (!href) {
    return null;
  }

  // info 处理 data URL(直接返回,不进行绝对化)
  if (href.startsWith('data:')) {
    return {
      url: href,
      rel,
      priority: getRelPriority(rel),
      sizes,
    };
  }

  // info 解析为绝对 URL
  try {
    const absoluteUrl = new URL(href, baseUrl).toString();

    return {
      url: absoluteUrl,
      rel,
      priority: getRelPriority(rel),
      sizes,
    };
  } catch {
    return null;
  }
};

// info 获取 rel 属性的优先级
const getRelPriority = (rel: string): number => {
  const normalizedRel = rel.toLowerCase().trim();
  const index = FAVICON_REL_PRIORITY.findIndex(
    (target) => normalizedRel === target || normalizedRel.includes(target),
  );

  return index === -1 ? FAVICON_REL_PRIORITY.length : index;
};

// info 从 webmanifest 内容解析图标
const parseManifestIcons = (
  manifestText: string,
  manifestUrl: string,
): FaviconCandidate[] => {
  try {
    const manifest = JSON.parse(manifestText) as { icons?: Array<{ src?: string; sizes?: string }> };
    const icons = manifest.icons || [];

    return icons
      .map((icon) => {
        if (!icon.src) {
          return null;
        }

        try {
          const absoluteUrl = icon.src.startsWith('data:')
            ? icon.src
            : new URL(icon.src, manifestUrl).toString();

          return {
            url: absoluteUrl,
            rel: 'manifest',
            priority: FAVICON_REL_PRIORITY.length,
            sizes: icon.sizes,
          } as FaviconCandidate;
        } catch {
          return null;
        }
      })
      .filter((candidate): candidate is FaviconCandidate => candidate !== null);
  } catch {
    return [];
  }
};

// info 从 HTML 中提取 favicon 候选 URL 列表
export const extractFaviconCandidates = (params: {
  html: string;
  baseUrl: string;
}): FaviconCandidate[] => {
  const { html, baseUrl } = params;

  if (!html || html.trim().length === 0) {
    return [];
  }

  let document: Document | null = null;

  try {
    const { document: parsedDocument } = parseHTML(html);
    document = parsedDocument;
  } catch {
    return [];
  }

  if (!document) {
    return [];
  }

  const candidates: FaviconCandidate[] = [];
  const linkElements = document.querySelectorAll('link[rel]');

  linkElements.forEach((node) => {
    const linkElement = node as HTMLLinkElement;
    const candidate = parseLinkElement(linkElement, baseUrl);
    if (candidate) {
      candidates.push(candidate);
    }
  });

  // info 按优先级排序(数字小的在前)
  candidates.sort((a, b) => a.priority - b.priority);

  return candidates;
};

// info 解析 manifest 内容并返回候选列表
export const parseManifest = (params: {
  manifestText: string;
  manifestUrl: string;
}): FaviconCandidate[] => {
  return parseManifestIcons(params.manifestText, params.manifestUrl);
};

// info 构造默认 favicon URL(origin + /favicon.ico)
export const buildDefaultFaviconUrl = (pageUrl: string): string | null => {
  try {
    const urlObj = new URL(pageUrl);

    return `${urlObj.origin}/favicon.ico`;
  } catch {
    return null;
  }
};

// info 从候选列表中选取最佳 favicon URL(过滤 data URL 优先级处理)
export const pickBestFaviconUrl = (candidates: FaviconCandidate[]): string | null => {
  if (candidates.length === 0) {
    return null;
  }

  // info 优先返回 data URL(无需再抓取)
  const dataUrlCandidate = candidates.find((candidate) => candidate.url.startsWith('data:'));
  if (dataUrlCandidate) {
    return dataUrlCandidate.url;
  }

  // info 否则按优先级返回第一个
  return candidates[0].url;
};
