/**
 * 会话 EPUB 导出构建
 *
 * 口径：
 * - 产出合法 EPUB 3 包：mimetype 首条存储，容器与 OPF/NAV/章节齐备；
 * - 章节按消息数切分，目录与 spine 一一对应；
 * - 附件图片作为包内资源写入，章节用相对路径引用，不引入外部资源；
 * - 超出体积上限时从尾部省略消息并写入上限说明，保证包体有界。
 */

import { createHash } from 'node:crypto';
import { truncateTextToBytes, truncateTextToChars } from './htmlEscapeCore';
import { escapeXml, xmlDeclaration } from './ooxmlXmlCore';
import { buildStoredZip } from './zipStoreCore';

/** 会话消息（已脱敏） */
export interface EpubSessionMessage {
  /** 角色 */
  role: string;
  /** 内容 */
  content: string;
  /** 时间戳（毫秒，可选） */
  at?: number;
}

/** 附件资源 */
export interface EpubAttachmentInput {
  /** 展示名称 */
  name: string;
  /** MIME 类型 */
  mimeType: string;
  /** 图片字节 */
  data: Buffer;
}

/** 构建选项 */
export interface EpubBuildOptions {
  /** 体积上限（缺省 2 MiB） */
  maxBytes?: number;
  /** 每章消息数（缺省 60） */
  messagesPerChapter?: number;
  /** 附件图片 */
  attachments?: readonly EpubAttachmentInput[];
}

/** 默认体积上限（字节） */
export const EPUB_MAX_BYTES = 2 * 1024 * 1024;

/** 默认每章消息数 */
export const EPUB_DEFAULT_MESSAGES_PER_CHAPTER = 60;

/** 单条消息正文最大字符数 */
const EPUB_MAX_MESSAGE_CHARS = 200_000;

/** 单张附件图片上限（字节） */
const EPUB_MAX_ATTACHMENT_BYTES = 256 * 1024;

/** 角色显示名 */
const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
  system: '系统',
  subagent: '子会话',
  attachment: '附件',
};

/** EPUB 容器描述 */
const CONTAINER_XML = `${xmlDeclaration()}<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

/** EPUB 样式 */
const EPUB_STYLE = `body { font-family: serif; line-height: 1.7; margin: 1.2em; }
h1 { font-size: 1.5em; margin: 0 0 1em; }
section { margin: 0 0 1.2em; }
h2 { font-size: 1em; margin: 0 0 0.4em; }
p { margin: 0 0 0.5em; white-space: pre-wrap; overflow-wrap: anywhere; }
.time { font-size: 0.8em; opacity: 0.65; margin-left: 0.6em; }
figure { margin: 0 0 1em; }
img { max-width: 100%; height: auto; }
.notice { color: #8a5a00; }`;

/** 包内章节 */
interface EpubChapter {
  /** 文件名（text/ 下） */
  file: string;
  /** 标题 */
  title: string;
  /** XHTML */
  xhtml: string;
}

/** 包内资源 */
interface EpubResource {
  /** 包内路径 */
  path: string;
  /** 章节内引用地址 */
  href: string;
  /** MIME 类型 */
  mimeType: string;
  /** 字节 */
  data: Buffer;
}

/** 图片 MIME 转扩展名 */
function extensionForMime(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes('png')) return 'png';
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return 'jpg';
  if (normalized.includes('webp')) return 'webp';
  if (normalized.includes('gif')) return 'gif';
  if (normalized.includes('avif')) return 'avif';
  if (normalized.includes('heic') || normalized.includes('heif')) return 'heic';
  return 'bin';
}

/** 内容按行拆分 */
function toLines(content: string): string[] {
  return content.split(/\r?\n/);
}

/** 章节标题（首行预览） */
function chapterTitle(index: number, messages: readonly EpubSessionMessage[]): string {
  const firstLine =
    messages[0]?.content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? '';
  const preview = firstLine.length > 40 ? `${firstLine.slice(0, 40)}…` : firstLine;
  return preview ? `第 ${index + 1} 章 · ${preview}` : `第 ${index + 1} 章`;
}

/**
 * 生成章节 XHTML
 *
 * @param messages 消息
 * @param title 章节标题
 * @param images 章节内图片引用
 * @param notice 体积提示（可选）
 * @returns XHTML 文本
 */
function buildChapterXhtml(
  messages: readonly EpubSessionMessage[],
  title: string,
  images: readonly string[],
  notice?: string,
): string {
  const sections = messages
    .map((message) => {
      const label = ROLE_LABEL[message.role] ?? message.role;
      const stamp = message.at ? new Date(message.at).toISOString() : '';
      const paragraphs = toLines(message.content)
        .map((line) => `<p>${escapeXml(line) || '&#160;'}</p>`)
        .join('');
      return `<section><h2>${escapeXml(label)}${stamp ? `<span class="time">${escapeXml(stamp)}</span>` : ''}</h2>${paragraphs}</section>`;
    })
    .join('');
  const figures = images
    .map((href) => `<figure><img src="${escapeXml(href)}" alt="附件图片"/></figure>`)
    .join('');
  const noticeHtml = notice ? `<p class="notice">${escapeXml(notice)}</p>` : '';
  return `${xmlDeclaration()}<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeXml(title)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head><body><h1>${escapeXml(title)}</h1>${noticeHtml}${sections}${figures}</body></html>`;
}

/** 生成章节 XHTML 列表 */
function buildChapters(
  messages: readonly EpubSessionMessage[],
  perChapter: number,
  resources: readonly EpubResource[],
  notice?: string,
): EpubChapter[] {
  const chapters: EpubChapter[] = [];
  const groups: EpubSessionMessage[][] = [];
  for (let index = 0; index < messages.length; index += perChapter) {
    groups.push(messages.slice(index, index + perChapter));
  }
  if (groups.length === 0) {
    groups.push([]);
  }
  groups.forEach((group, index) => {
    const images = index === groups.length - 1 ? resources.map((item) => item.href) : [];
    const title = chapterTitle(index, group);
    const file = `text/chapter-${index + 1}.xhtml`;
    chapters.push({
      file,
      title,
      xhtml: buildChapterXhtml(group, title, images, index === groups.length - 1 ? notice : undefined),
    });
  });
  return chapters;
}

/** 组装 EPUB 字节 */
function assembleEpub(
  chapters: readonly EpubChapter[],
  resources: readonly EpubResource[],
  title: string,
): Buffer {
  const identifier = `urn:yuna:${createHash('sha256').update(title).digest('hex').slice(0, 24)}`;
  const manifestChapters = chapters
    .map((chapter, index) => `<item id="chapter-${index + 1}" href="${chapter.file}" media-type="application/xhtml+xml"/>`)
    .join('');
  const manifestResources = resources
    .map((resource, index) => `<item id="resource-${index + 1}" href="${resource.href}" media-type="${resource.mimeType}"/>`)
    .join('');
  const contentOpf = `${xmlDeclaration()}<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${identifier}</dc:identifier><dc:title>${escapeXml(title)}</dc:title><dc:language>zh-CN</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="style" href="style.css" media-type="text/css"/>${manifestChapters}${manifestResources}</manifest><spine><itemref idref="nav"/>${chapters.map((_, index) => `<itemref idref="chapter-${index + 1}"/>`).join('')}</spine></package>`;
  const navItems = chapters
    .map((chapter) => `<li><a href="${chapter.file}">${escapeXml(chapter.title)}</a></li>`)
    .join('');
  const navXhtml = `${xmlDeclaration()}<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeXml(title)}</title></head><body><nav epub:type="toc" id="toc"><h1>目录</h1><ol>${navItems}</ol></nav></body></html>`;

  return buildStoredZip([
    { path: 'mimetype', content: 'application/epub+zip' },
    { path: 'META-INF/container.xml', content: CONTAINER_XML },
    { path: 'OEBPS/content.opf', content: contentOpf },
    { path: 'OEBPS/nav.xhtml', content: navXhtml },
    { path: 'OEBPS/style.css', content: EPUB_STYLE },
    ...chapters.map((chapter) => ({ path: `OEBPS/${chapter.file}`, content: chapter.xhtml })),
    ...resources.map((resource) => ({ path: `OEBPS/${resource.href}`, content: resource.data })),
  ]);
}

/** 归一附件资源（超限或非图片丢弃） */
function normalizeResources(attachments: readonly EpubAttachmentInput[]): EpubResource[] {
  const resources: EpubResource[] = [];
  attachments.forEach((attachment, index) => {
    if (!attachment.mimeType.startsWith('image/')) {
      return;
    }
    if (attachment.data.length === 0 || attachment.data.length > EPUB_MAX_ATTACHMENT_BYTES) {
      return;
    }
    const file = `images/${index + 1}.${extensionForMime(attachment.mimeType)}`;
    resources.push({
      path: `OEBPS/${file}`,
      href: file,
      mimeType: attachment.mimeType,
      data: attachment.data,
    });
  });
  return resources;
}

/** 截断单条消息正文到字符上限 */
function capMessageContent(messages: readonly EpubSessionMessage[]): EpubSessionMessage[] {
  return messages.map((message) => ({
    ...message,
    content: truncateTextToChars(message.content, EPUB_MAX_MESSAGE_CHARS).text,
  }));
}

/**
 * 生成 EPUB 包
 *
 * @param messages 消息
 * @param title 标题
 * @param options 构建选项
 * @returns EPUB 字节
 */
export function buildSessionEpub(
  messages: readonly EpubSessionMessage[],
  title: string,
  options: EpubBuildOptions = {},
): Buffer {
  const safeTitle = title || '会话导出';
  const maxBytes = Math.max(1024, options.maxBytes ?? EPUB_MAX_BYTES);
  const perChapter = Math.max(1, options.messagesPerChapter ?? EPUB_DEFAULT_MESSAGES_PER_CHAPTER);
  const resources = normalizeResources(options.attachments ?? []);
  const capped = capMessageContent(messages);

  let included = capped.length;
  let includeResources = true;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    // info 单条超长消息放不下时，截断首条正文后再尝试
    if (included === 0 && capped.length > 0) {
      const truncatedFirst = {
        ...capped[0],
        content: truncateTextToBytes(
          capped[0].content,
          Math.max(1024, Math.floor(maxBytes * 0.6)),
          '\n…（内容超限，已截断）',
        ).text,
      };
      const notice = `导出已达体积上限 ${maxBytes} 字节，首条消息已截断。`;
      const buffer = assembleEpub(
        buildChapters([truncatedFirst], perChapter, [], notice),
        [],
        safeTitle,
      );
      if (buffer.length <= maxBytes) {
        return buffer;
      }
      break;
    }
    const subset = capped.slice(0, included);
    const notice =
      included < capped.length
        ? `导出已达体积上限 ${maxBytes} 字节，已省略 ${capped.length - included} 条消息。`
        : undefined;
    const chapters = buildChapters(subset, perChapter, includeResources ? resources : [], notice);
    const buffer = assembleEpub(chapters, includeResources ? resources : [], safeTitle);
    if (buffer.length <= maxBytes) {
      return buffer;
    }
    if (included > 0) {
      const step = Math.max(1, Math.floor(included * 0.2));
      included = Math.max(0, included - step);
      continue;
    }
    if (includeResources && resources.length > 0) {
      includeResources = false;
      continue;
    }
    break;
  }
  throw new Error(`EPUB 体积上限 ${maxBytes} 字节过小，无法容纳文档骨架`);
}
