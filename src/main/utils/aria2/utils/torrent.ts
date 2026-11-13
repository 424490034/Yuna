import { createHash } from 'node:crypto';

/** 种子文件条目 */
export interface TorrentFileEntry {
  /** 从 1 开始的文件序号 */
  index: number;
  /** 相对路径 */
  path: string;
  /** 文件大小 */
  length: number;
}

/** 种子元数据 */
export interface TorrentMetadata {
  /** 任务名称 */
  name: string;
  /** info hash */
  infoHash: string;
  /** 总大小 */
  totalLength: number;
  /** 是否为多文件种子 */
  multiFile: boolean;
  /** 文件列表 */
  files: TorrentFileEntry[];
}

/** 解析后的 bencode 值 */
interface ParsedValue {
  /** 原始起点 */
  start: number;
  /** 原始终点 */
  end: number;
  /** 普通值 */
  value?: string | number | Array<unknown> | Record<string, unknown>;
  /** 列表子项 */
  list?: ParsedValue[];
  /** 字典子项 */
  dict?: Map<string, ParsedValue>;
}

/**
 * 解析 bencode 值
 * @param buffer 原始数据
 * @param offset 起始位置
 * @returns 解析结果
 */
const parseValue = (buffer: Buffer, offset: number): ParsedValue => {
  if (offset >= buffer.length) {
    throw new Error('种子数据不完整');
  }
  const token = buffer[offset];

  // 整数
  if (token === 0x69) {
    const end = buffer.indexOf(0x65, offset + 1);
    if (end < 0) {
      throw new Error('种子整数格式错误');
    }
    const text = buffer.subarray(offset + 1, end).toString('utf8');
    if (!/^-?\d+$/.test(text)) {
      throw new Error('种子整数格式错误');
    }
    return { start: offset, end: end + 1, value: Number(text) };
  }

  // 列表
  if (token === 0x6c) {
    const list: ParsedValue[] = [];
    let cursor = offset + 1;
    while (cursor < buffer.length && buffer[cursor] !== 0x65) {
      const item = parseValue(buffer, cursor);
      list.push(item);
      cursor = item.end;
    }
    if (cursor >= buffer.length) {
      throw new Error('种子列表格式错误');
    }
    return {
      start: offset,
      end: cursor + 1,
      list,
      value: list.map((item) => item.value),
    };
  }

  // 字典
  if (token === 0x64) {
    const dict = new Map<string, ParsedValue>();
    const value: Record<string, unknown> = {};
    let cursor = offset + 1;
    while (cursor < buffer.length && buffer[cursor] !== 0x65) {
      const key = parseValue(buffer, cursor);
      if (typeof key.value !== 'string') {
        throw new Error('种子字典键格式错误');
      }
      const item = parseValue(buffer, key.end);
      dict.set(key.value, item);
      value[key.value] = item.value;
      cursor = item.end;
    }
    if (cursor >= buffer.length) {
      throw new Error('种子字典格式错误');
    }
    return { start: offset, end: cursor + 1, dict, value };
  }

  // 字符串
  if (token >= 0x30 && token <= 0x39) {
    const colon = buffer.indexOf(0x3a, offset);
    if (colon < 0) {
      throw new Error('种子字符串格式错误');
    }
    const lengthText = buffer.subarray(offset, colon).toString('utf8');
    if (!/^\d+$/.test(lengthText)) {
      throw new Error('种子字符串长度错误');
    }
    const length = Number(lengthText);
    const start = colon + 1;
    const end = start + length;
    if (end > buffer.length) {
      throw new Error('种子字符串长度超出数据范围');
    }
    return {
      start: offset,
      end,
      value: buffer.subarray(start, end).toString('utf8'),
    };
  }

  throw new Error('不支持的种子数据类型');
};

/**
 * 解析种子元数据
 * @param base64 种子文件 base64
 * @returns 种子元数据
 */
export const parseTorrentMetadata = (base64: string): TorrentMetadata => {
  const payload = base64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!payload) {
    throw new Error('种子数据为空');
  }
  const buffer = Buffer.from(payload, 'base64');
  const root = parseValue(buffer, 0);
  if (!root.dict) {
    throw new Error('种子根节点必须是字典');
  }

  const info = root.dict.get('info');
  if (!info?.dict) {
    throw new Error('种子缺少 info 信息');
  }

  const name = String(
    info.dict.get('name.utf-8')?.value ??
      info.dict.get('name')?.value ??
      '未命名种子',
  );

  const files: TorrentFileEntry[] = [];
  const fileList = info.dict.get('files')?.list;
  const multiFile = Boolean(fileList && fileList.length > 0);
  if (fileList && fileList.length > 0) {
    fileList.forEach((item, fileIndex) => {
      if (!item.dict) {
        return;
      }
      const path = (item.dict.get('path')?.list ?? [])
        .map((part) => String(part.value ?? ''))
        .filter(Boolean)
        .join('/');
      const length = Number(item.dict.get('length')?.value ?? 0);
      files.push({
        index: fileIndex + 1,
        path: path || `${name}/${fileIndex + 1}`,
        length: Number.isFinite(length) ? length : 0,
      });
    });
  } else {
    const length = Number(info.dict.get('length')?.value ?? 0);
    files.push({
      index: 1,
      path: name,
      length: Number.isFinite(length) ? length : 0,
    });
  }

  const totalLength = files.reduce((sum, file) => sum + file.length, 0);
  const infoHash = createHash('sha1')
    .update(buffer.subarray(info.start, info.end))
    .digest('hex');

  return { name, infoHash, totalLength, multiFile, files };
};
