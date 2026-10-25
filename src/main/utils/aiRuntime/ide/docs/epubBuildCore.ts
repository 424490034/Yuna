/**
 * 会话 EPUB 导出构建
 *
 * 口径：
 * - 产出合法 EPUB 3 包：mimetype 首条存储，容器与 OPF/NAV/章节齐备；
 * - 章节按消息分段，保留换行；不引入外部资源；
 * - 仅做文本转义，脱敏由调用方在传入前完成。
 */

import { createHash } from 'node:crypto';
import { buildStoredZip } from './zipStoreCore';
import { escapeXml, xmlDeclaration } from './ooxmlXmlCore';

/** 会话消息（已脱敏） */
export interface EpubSessionMessage {
  /** 角色 */
  role: string;
  /** 内容 */
  content: string;
  /** 时间戳（毫秒，可选） */
  at?: number;
}

/** 角色显示名 */
const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
  system: '系统',
};

/** EPUB 容器描述 */
const CONTAINER_XML = `${xmlDeclaration()}<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

/** EPUB 样式 */
const EPUB_STYLE = `body { font-family: serif; line-height: 1.7; margin: 1.2em; }
h1 { font-size: 1.5em; margin: 0 0 1em; }
section { margin: 0 0 1.2em; }
h2 { font-size: 1em; margin: 0 0 0.4em; }
p { margin: 0 0 0.5em; white-space: pre-wrap; overflow-wrap: anywhere; }
.time { font-size: 0.8em; opacity: 0.65; margin-left: 0.6em; }`;

/** 内容按行拆分 */
function toLines(content: string): string[] {
  return content.split(/\r?\n/);
}

/**
 * 生成章节 XHTML
 *
 * @param messages 消息
 * @param title 标题
 * @returns XHTML 文本
 */
function buildChapterXhtml(
  messages: readonly EpubSessionMessage[],
  title: string,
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
  return `${xmlDeclaration()}<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeXml(title)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head><body><h1>${escapeXml(title)}</h1>${sections}</body></html>`;
}

/**
 * 生成 EPUB 包
 *
 * @param messages 消息
 * @param title 标题
 * @returns EPUB 字节
 */
export function buildSessionEpub(
  messages: readonly EpubSessionMessage[],
  title: string,
): Buffer {
  const safeTitle = title || '会话导出';
  const identifier = `urn:yuna:${createHash('sha256').update(safeTitle).digest('hex').slice(0, 24)}`;
  const chapter = buildChapterXhtml(messages, safeTitle);
  const contentOpf = `${xmlDeclaration()}<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${identifier}</dc:identifier><dc:title>${escapeXml(safeTitle)}</dc:title><dc:language>zh-CN</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="chapter" href="text/chapter.xhtml" media-type="application/xhtml+xml"/><item id="style" href="style.css" media-type="text/css"/></manifest><spine><itemref idref="nav"/><itemref idref="chapter"/></spine></package>`;
  const navXhtml = `${xmlDeclaration()}<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeXml(safeTitle)}</title></head><body><nav epub:type="toc" id="toc"><h1>目录</h1><ol><li><a href="text/chapter.xhtml">${escapeXml(safeTitle)}</a></li></ol></nav></body></html>`;

  return buildStoredZip([
    { path: 'mimetype', content: 'application/epub+zip' },
    { path: 'META-INF/container.xml', content: CONTAINER_XML },
    { path: 'OEBPS/content.opf', content: contentOpf },
    { path: 'OEBPS/nav.xhtml', content: navXhtml },
    { path: 'OEBPS/style.css', content: EPUB_STYLE },
    { path: 'OEBPS/text/chapter.xhtml', content: chapter },
  ]);
}
