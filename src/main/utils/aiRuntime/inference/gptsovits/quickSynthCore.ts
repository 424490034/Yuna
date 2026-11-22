// info 快捷语音生成纯核心：切句、WAV data 块解析与多段拼接、文本文件导入（无 IO 便于单测）

import iconv from 'iconv-lite'

/** 快捷生成单段合成硬上限（字符；GPT-SoVITS 长文本音素截断前留余量） */
export const QUICK_SYNTH_MAX_SEGMENT_CHARS = 280

/** 快捷生成可导入的文本文件扩展名 */
const QUICK_TEXT_EXTENSIONS = new Set(['.txt', '.md'])

/** 单次导入文本大小上限（字节；约 5 万汉字，超出拒绝防内存与合成时长失控） */
export const QUICK_TEXT_MAX_BYTES = 2 * 1024 * 1024

/**
 * 校验待导入文件是否为受支持的文本类型
 * @param filePath 文件路径
 * @returns 是否受支持
 */
export function validateQuickTextFile(filePath: string): boolean {
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase()
  return QUICK_TEXT_EXTENSIONS.has(ext)
}

/**
 * 解码文本文件字节为字符串（UTF-8 BOM / UTF-16LE BOM 自动识别，其余按 UTF-8 严格解码，
 * 失败回退 GBK——覆盖 Windows 记事本 ANSI 落盘场景）
 * @param buffer 文件原始字节
 * @returns 解码后的文本
 */
export async function decodeTextFileBuffer(buffer: Buffer): Promise<string> {
  if (buffer.length === 0) {
    return ''
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return iconv.decode(buffer.subarray(2), 'utf16le')
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.toString('utf8', 3)
  }
  const utf8 = buffer.toString('utf8')
  // info UTF-8 严格校验：回读再编码不一致即含非法序列，回退 GBK
  if (Buffer.compare(Buffer.from(utf8, 'utf8'), buffer) === 0) {
    return utf8
  }
  return iconv.decode(buffer, 'gbk')
}

/**
 * 按句末标点切分文本；无标点短文整段返回，超长段在句内标点软切、必要时硬切。
 * 切分结果拼接后与原文一致（不丢字符），空白文本返回空数组。
 * @param text 待切分文本
 * @param maxLen 单段字符上限
 * @returns 句段列表
 */
export function splitQuickSynthSentences(text: string, maxLen = QUICK_SYNTH_MAX_SEGMENT_CHARS): string[] {
  const source = text.trim();
  if (!source) {
    return [];
  }
  // info 句末标点切分（标点跟随前句）；无命中时整段作为单段处理
  const sentenceParts = source.split(/(?<=[。！？!?…；;])/).filter((part) => part.length > 0);
  const parts = sentenceParts.length > 0 ? sentenceParts : [source];
  const out: string[] = [];
  for (const part of parts) {
    if (part.length <= maxLen) {
      out.push(part);
      continue;
    }
    // info 超长段：先在句内标点处软切，再对仍超长的小段硬切
    let buffer = '';
    for (const clause of part.split(/(?<=[，,、：:—])/)) {
      if ((buffer + clause).length > maxLen && buffer) {
        out.push(buffer);
        buffer = clause;
      } else {
        buffer += clause;
      }
      while (buffer.length > maxLen) {
        out.push(buffer.slice(0, maxLen));
        buffer = buffer.slice(maxLen);
      }
    }
    if (buffer) {
      out.push(buffer);
    }
  }
  return out;
}

/** WAV data 块解析结果 */
export interface WavPcmInfo {
  /** data 块原始字节 */
  data: Buffer;
  /** 采样率 */
  sampleRate: number;
  /** 声道数 */
  channels: number;
  /** 位深 */
  bitsPerSample: number;
}

/**
 * 解析 WAV 的 fmt 参数与 data 块字节（容忍 RIFF 内附加块，如 LIST）。
 * @param buffer WAV 字节
 * @returns 解析结果；非法 RIFF/WAVE 头时抛错
 */
export function parseWavPcm(buffer: Buffer): WavPcmInfo {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('非法 WAV：缺少 RIFF/WAVE 头');
  }
  let offset = 12;
  let fmt: { sampleRate: number; channels: number; bitsPerSample: number } | null = null;
  let data: Buffer | null = null;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ') {
      fmt = {
        channels: buffer.readUInt16LE(bodyStart + 2),
        sampleRate: buffer.readUInt32LE(bodyStart + 4),
        bitsPerSample: buffer.readUInt16LE(bodyStart + 14),
      };
    } else if (chunkId === 'data') {
      const end = Math.min(bodyStart + chunkSize, buffer.length);
      data = buffer.subarray(bodyStart, end);
    }
    // info RIFF 块按偶数字节推进，块长为奇数时补齐一个填充字节
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }
  if (!fmt || !data) {
    throw new Error('非法 WAV：缺少 fmt 或 data 块');
  }
  return { data, sampleRate: fmt.sampleRate, channels: fmt.channels, bitsPerSample: fmt.bitsPerSample };
}

/**
 * 构建标准 44 字节 PCM WAV 头
 * @param dataLength data 块字节数
 * @param sampleRate 采样率
 * @param channels 声道数
 * @param bitsPerSample 位深
 * @returns WAV 头字节
 */
export function buildWavHeader(dataLength: number, sampleRate: number, channels: number, bitsPerSample: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataLength, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE((sampleRate * channels * bitsPerSample) / 8, 28);
  header.writeUInt16LE((channels * bitsPerSample) / 8, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataLength, 40);
  return header;
}

/**
 * 拼接多段同格式 WAV 为单个合法 WAV（PCM 字节直接串联）。
 * @param buffers WAV 段列表
 * @returns 拼接后的 WAV 字节；空输入或格式不一致时抛错
 */
export function concatWavBuffers(buffers: readonly Buffer[]): Buffer {
  if (buffers.length === 0) {
    throw new Error('没有可拼接的音频段');
  }
  const parsed = buffers.map((buffer) => parseWavPcm(buffer));
  const first = parsed[0];
  for (const info of parsed) {
    if (info.sampleRate !== first.sampleRate || info.channels !== first.channels || info.bitsPerSample !== first.bitsPerSample) {
      throw new Error('音频段格式不一致，无法拼接');
    }
  }
  const data = Buffer.concat(parsed.map((info) => info.data));
  return Buffer.concat([buildWavHeader(data.length, first.sampleRate, first.channels, first.bitsPerSample), data]);
}
