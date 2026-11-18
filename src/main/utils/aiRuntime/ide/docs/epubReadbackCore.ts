/**
 * EPUB 包回读校验
 *
 * 口径：
 * - 按包结构回读：mimetype → 容器 → OPF 清单/spine → 导航目录；
 * - 清单条目、spine 引用与目录链接都必须能在包内定位；
 * - 仅用于自检与验收，不依赖外部 XML/ZIP 库。
 */

import { readStoredZip } from './zipMemoryReadCore';

/** 章节引用 */
export interface EpubChapterRef {
  /** 清单 id */
  id: string;
  /** 相对 OPF 目录的路径 */
  href: string;
  /** 导航标题 */
  title: string;
}

/** 包内资源 */
export interface EpubResourceRef {
  /** 相对 OPF 目录的路径 */
  href: string;
  /** MIME 类型 */
  mediaType: string;
  /** 字节数 */
  bytes: number;
}

/** 回读结论 */
export interface EpubPackageReport {
  /** 是否通过 */
  ok: boolean;
  /** 错误说明 */
  errors: string[];
  /** 标题 */
  title: string;
  /** 语言 */
  language: string;
  /** spine 章节 */
  chapters: EpubChapterRef[];
  /** 包内资源 */
  resources: EpubResourceRef[];
  /** 导航链接目标（相对 OPF 目录） */
  tocLinks: string[];
}

/** 清单条目 */
interface ManifestItem {
  /** 清单 id */
  id: string;
  /** 原始 href */
  href: string;
  /** MIME 类型 */
  mediaType: string;
  /** 属性串 */
  properties: string;
}

/** 提取标签属性 */
function parseAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of tag.matchAll(/([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*"([^"]*)"/g)) {
    attributes[match[1]] = match[2];
  }
  return attributes;
}

/** POSIX 路径归一化 */
function normalizePosix(value: string): string {
  const parts: string[] = [];
  for (const part of value.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

/** 拼接相对路径 */
function joinPosix(base: string, href: string): string {
  return normalizePosix(base ? `${base}/${href}` : href);
}

/** 取目录部分 */
function dirnamePosix(value: string): string {
  const index = value.lastIndexOf('/');
  return index < 0 ? '' : value.slice(0, index);
}

/** 取文件名 */
function basenamePosix(value: string): string {
  const index = value.lastIndexOf('/');
  return index < 0 ? value : value.slice(index + 1);
}

/** 读取文本条目（不存在返回 null） */
function readText(entries: Map<string, Buffer>, path: string): string | null {
  return entries.get(path)?.toString('utf8') ?? null;
}

/** 提取 XML 文本节点 */
function readElementText(xml: string, tagName: string): string {
  const pattern = new RegExp(`<\\s*${tagName}[^>]*>([\\s\\S]*?)<\\s*/\\s*${tagName}\\s*>`, 'i');
  const matched = pattern.exec(xml);
  return matched?.[1]?.trim() ?? '';
}

/** 解码常见 XML 实体 */
function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/** 清洗 XHTML 为纯文本 */
function toPlainText(xhtml: string): string {
  return decodeEntities(
    xhtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<\/(?:p|h1|h2|h3|li|section|div|nav)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/**
 * 回读 EPUB 包
 *
 * @param buffer EPUB 字节
 * @returns 回读结论
 */
export function readEpubPackage(buffer: Buffer): EpubPackageReport {
  const errors: string[] = [];
  const report: EpubPackageReport = {
    ok: false,
    errors,
    title: '',
    language: '',
    chapters: [],
    resources: [],
    tocLinks: [],
  };
  let zip: ReturnType<typeof readStoredZip>;
  try {
    zip = readStoredZip(buffer);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
    return report;
  }
  if (!zip.order.includes('mimetype')) {
    errors.push('EPUB 缺少 mimetype 条目');
  } else if (zip.order[0] !== 'mimetype') {
    errors.push('EPUB mimetype 必须是包内首条');
  }
  if ((zip.entries.get('mimetype')?.toString('utf8') ?? '').trim() !== 'application/epub+zip') {
    errors.push('EPUB mimetype 内容非法');
  }
  const containerXml = readText(zip.entries, 'META-INF/container.xml');
  if (!containerXml) {
    errors.push('EPUB 缺少 META-INF/container.xml');
    return report;
  }
  const rootfileMatch = /<rootfile\b[^>]*\bfull-path\s*=\s*"([^"]+)"/i.exec(containerXml);
  const opfPath = rootfileMatch?.[1] ? normalizePosix(rootfileMatch[1]) : '';
  if (!opfPath) {
    errors.push('EPUB 容器缺少 rootfile full-path');
    return report;
  }
  const opfXml = readText(zip.entries, opfPath);
  if (!opfXml) {
    errors.push(`EPUB 缺少 OPF 文件：${opfPath}`);
    return report;
  }
  report.title = decodeEntities(readElementText(opfXml, 'dc:title'));
  report.language = decodeEntities(readElementText(opfXml, 'dc:language'));
  if (!report.title) {
    errors.push('EPUB 缺少 dc:title');
  }

  const manifest = new Map<string, ManifestItem>();
  for (const match of opfXml.matchAll(/<item\b[^>]*\/?>/gi)) {
    const attributes = parseAttributes(match[0]);
    const id = attributes.id ?? '';
    const href = attributes.href ?? '';
    if (!id || !href) {
      continue;
    }
    manifest.set(id, {
      id,
      href,
      mediaType: attributes['media-type'] ?? '',
      properties: attributes.properties ?? '',
    });
  }
  const baseDir = dirnamePosix(opfPath);

  for (const item of manifest.values()) {
    const resolved = joinPosix(baseDir, item.href);
    const content = zip.entries.get(resolved);
    if (!content) {
      errors.push(`EPUB 清单条目缺失：${item.href}`);
      continue;
    }
    if (item.mediaType.startsWith('image/')) {
      report.resources.push({
        href: normalizePosix(item.href),
        mediaType: item.mediaType,
        bytes: content.length,
      });
    }
  }

  const spineIds = [...opfXml.matchAll(/<itemref\b[^>]*>/gi)]
    .map((match) => parseAttributes(match[0]).idref ?? '')
    .filter((idref) => idref.length > 0);
  if (spineIds.length === 0) {
    errors.push('EPUB spine 为空');
  }
  const navItem =
    [...manifest.values()].find((item) => item.properties.split(/\s+/).includes('nav')) ??
    [...manifest.values()].find((item) => item.id === 'nav');

  const navDir = navItem ? dirnamePosix(joinPosix(baseDir, navItem.href)) : baseDir;
  const navHrefs = navItem
    ? [
        ...(readText(zip.entries, joinPosix(baseDir, navItem.href)) ?? '').matchAll(
          /<a\b[^>]*\bhref\s*=\s*"([^"]+)"/gi,
        ),
      ]
        .map((match) => match[1])
        .filter((href) => !isExternalHref(href))
    : [];
  const titleByHref = new Map<string, string>();
  for (const match of (navItem
    ? readText(zip.entries, joinPosix(baseDir, navItem.href)) ?? ''
    : ''
  ).matchAll(/<a\b[^>]*\bhref\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    titleByHref.set(normalizePosix(match[1]), toPlainText(match[2]));
  }
  for (const href of navHrefs) {
    const opfRelative = normalizePosix(joinPosix(navDir, href).slice(baseDir.length ? baseDir.length + 1 : 0));
    if (!zip.entries.has(joinPosix(baseDir, opfRelative))) {
      errors.push(`EPUB 目录链接缺失：${href}`);
    }
    report.tocLinks.push(opfRelative);
  }

  for (const idref of spineIds) {
    const item = manifest.get(idref);
    if (!item) {
      errors.push(`EPUB spine 引用未在清单声明：${idref}`);
      continue;
    }
    if (navItem && item.id === navItem.id) {
      continue;
    }
    const href = normalizePosix(item.href);
    report.chapters.push({
      id: item.id,
      href,
      title: titleByHref.get(href) ?? basenamePosix(href),
    });
  }
  report.ok = errors.length === 0;
  return report;
}

/** 判定外部 href */
function isExternalHref(value: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value.trim());
}

/**
 * 按 spine 顺序读取章节纯文本
 *
 * @param buffer EPUB 字节
 * @returns 拼接文本
 */
export function readEpubText(buffer: Buffer): string {
  const report = readEpubPackage(buffer);
  if (!report.ok) {
    throw new Error(`EPUB 结构非法：${report.errors.join('; ')}`);
  }
  const zip = readStoredZip(buffer);
  const containerXml = zip.entries.get('META-INF/container.xml')?.toString('utf8') ?? '';
  const rootfile = /<rootfile\b[^>]*\bfull-path\s*=\s*"([^"]+)"/i.exec(containerXml)?.[1] ?? '';
  const opfPath = normalizePosix(rootfile);
  const baseDir = dirnamePosix(opfPath);
  return report.chapters
    .map((chapter) => {
      const xhtml = zip.entries.get(joinPosix(baseDir, chapter.href))?.toString('utf8') ?? '';
      return toPlainText(xhtml);
    })
    .filter((text) => text.length > 0)
    .join('\n\n');
}
