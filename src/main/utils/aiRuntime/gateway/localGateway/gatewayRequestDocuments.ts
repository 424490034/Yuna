/**
 * 将请求内的文档内容块转换为纯文本，供仅接受文本/图片的本地模型消费。
 *
 * 支持 Chat Completions `file`、Anthropic `document`、Responses `input_file`；
 * 解析失败返回可展示给客户端的 400 文本，不把底层错误抛给模型。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { extractAttachmentText } from '../../core/attachmentTextExtraction';

// JSON 对象形状
type JsonRecord = Record<string, unknown>;

// 判断值是否为普通对象
function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 解码 XML 文本中的常见实体
function decodeXmlText(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

// 提取 PPTX 中每页幻灯片的文本
async function extractPptxText(bytes: Buffer): Promise<string> {
  const JSZipModule = await import('jszip');
  const JSZip = JSZipModule.default ?? JSZipModule;
  const zip = await JSZip.loadAsync(bytes);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((left, right) => {
      const leftNo = Number(/slide(\d+)\.xml$/.exec(left)?.[1] ?? 0);
      const rightNo = Number(/slide(\d+)\.xml$/.exec(right)?.[1] ?? 0);
      return leftNo - rightNo;
    });
  const slides: string[] = [];
  for (const name of slideNames) {
    const xml = await zip.files[name]?.async('string');
    if (!xml) {
      continue;
    }
    const pieces = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((match) =>
      decodeXmlText(match[1]),
    );
    if (pieces.length > 0) {
      slides.push(`幻灯片 ${slides.length + 1}\n${pieces.join('\n')}`);
    }
  }
  return slides.join('\n\n').trim();
}

// 媒体类型到临时文件扩展名的兜底映射
function extensionForMedia(mediaType: string): string {
  if (mediaType.includes('pdf')) return '.pdf';
  if (mediaType.includes('wordprocessingml')) return '.docx';
  if (mediaType.includes('spreadsheetml')) return '.xlsx';
  if (mediaType.includes('presentationml')) return '.pptx';
  if (mediaType.includes('plain')) return '.txt';
  if (mediaType.includes('json')) return '.json';
  if (mediaType.includes('xml')) return '.xml';
  return '.bin';
}

// 从内容块读取文档字节与文件名
function readSource(part: JsonRecord): { data: string; mediaType: string; filename: string } | null {
  if (part.type === 'document') {
    const source = isRecord(part.source) ? part.source : null;
    if (!source || typeof source.data !== 'string') {
      return null;
    }
    return {
      data: source.data,
      mediaType: typeof source.media_type === 'string' ? source.media_type : '',
      filename: typeof part.title === 'string' ? part.title : 'document',
    };
  }
  if (part.type === 'file') {
    const file = isRecord(part.file) ? part.file : part;
    const data = file.file_data ?? file.data;
    if (typeof data !== 'string') {
      return null;
    }
    return {
      data,
      mediaType: typeof file.media_type === 'string' ? file.media_type : '',
      filename: typeof file.filename === 'string' ? file.filename : 'document',
    };
  }
  if (part.type === 'input_file') {
    const data = part.file_data;
    if (typeof data !== 'string') {
      return null;
    }
    return {
      data,
      mediaType: typeof part.media_type === 'string' ? part.media_type : '',
      filename: typeof part.filename === 'string' ? part.filename : 'document',
    };
  }
  return null;
}

// 解码 data URL 或裸 base64 文本
function decodeSource(data: string, mediaType: string): { bytes: Buffer; mediaType: string } {
  const dataUrl = /^data:([^;,]*)((?:;[^,]*)*),(.*)$/s.exec(data);
  if (dataUrl) {
    const header = dataUrl[1] || mediaType;
    const isBase64 = dataUrl[2].includes(';base64');
    const payload = dataUrl[3];
    return {
      bytes: isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8'),
      mediaType: header,
    };
  }
  return { bytes: Buffer.from(data, 'base64'), mediaType };
}

// 转换一个内容块；返回 null 表示该块不是受支持的文档块
async function convertPart(part: JsonRecord, signal?: AbortSignal): Promise<JsonRecord | null> {
  if (part.type !== 'document' && part.type !== 'file' && part.type !== 'input_file') {
    return null;
  }
  const source = readSource(part);
  if (!source) {
    throw new Error('document source is missing or unsupported');
  }
  const { bytes, mediaType } = decodeSource(source.data, source.mediaType);
  const extension = path.extname(source.filename) || extensionForMedia(mediaType);
  if (extension.toLowerCase() === '.pptx') {
    const text = await extractPptxText(bytes);
    if (!text) {
      throw new Error('document has no extractable text');
    }
    return part.type === 'input_file' ? { type: 'input_text', text } : { type: 'text', text };
  }
  const tempPath = path.join(os.tmpdir(), `yuna-gateway-doc-${randomUUID()}${extension}`);
  try {
    await fs.promises.writeFile(tempPath, bytes);
    const text = await extractAttachmentText(tempPath, mediaType || undefined, { signal });
    if (text === null) {
      throw new Error('document has no extractable text');
    }
    return part.type === 'input_file'
      ? { type: 'input_text', text }
      : { type: 'text', text };
  } finally {
    await fs.promises.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

// 遍历消息 content 数组并替换文档块
async function convertContentArray(content: unknown[], signal?: AbortSignal): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const item of content) {
    if (isRecord(item)) {
      const converted = await convertPart(item, signal);
      if (converted) {
        out.push(converted);
        continue;
      }
    }
    out.push(item);
  }
  return out;
}

// 转换请求体中的文档块
export async function convertGatewayRequestDocuments(
  body: unknown,
  signal?: AbortSignal,
): Promise<{ ok: true; body: unknown } | { ok: false; message: string }> {
  if (!isRecord(body)) {
    return { ok: true, body };
  }
  try {
    if (Array.isArray(body.messages)) {
      const messages = [];
      for (const message of body.messages) {
        if (isRecord(message) && Array.isArray(message.content)) {
          messages.push({ ...message, content: await convertContentArray(message.content, signal) });
        } else {
          messages.push(message);
        }
      }
      return { ok: true, body: { ...body, messages } };
    }
    if (Array.isArray(body.input)) {
      const input = [];
      for (const item of body.input) {
        if (isRecord(item) && Array.isArray(item.content)) {
          input.push({ ...item, content: await convertContentArray(item.content, signal) });
        } else if (isRecord(item)) {
          input.push((await convertPart(item, signal)) ?? item);
        } else {
          input.push(item);
        }
      }
      return { ok: true, body: { ...body, input } };
    }
    return { ok: true, body };
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : 'document could not be read';
    return { ok: false, message };
  }
}
