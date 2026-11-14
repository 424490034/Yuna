import {
  type DownloadSourceAnalysis,
  MAX_DOWNLOAD_INPUT_BYTES,
  MAX_DOWNLOAD_INPUT_LINES,
} from '../schemas/download-source';
import { infoHashToMagnetUri } from '../schemas/magnet-input';
import { analyzeDownloadSource } from './download-source';

/** 单行下载源分析结果 */
export interface DownloadInputLine {
  /** 行号 */
  line: number;
  /** 行起始下标 */
  start: number;
  /** 行结束下标 */
  end: number;
  /** 原始行内容 */
  raw: string;
  /** 待下载地址 */
  url: string;
  /** 是否可直接提交 */
  valid: boolean;
  /** 分析结果 */
  analysis: DownloadSourceAnalysis;
}

/**
 * 判断输入是否超限
 * @param text 原始输入
 * @returns 是否超限
 */
export const isDownloadInputTooLarge = (text: string): boolean =>
  text.length > MAX_DOWNLOAD_INPUT_BYTES ||
  new TextEncoder().encode(text).length > MAX_DOWNLOAD_INPUT_BYTES;

/**
 * 逐行分析下载输入
 * 保留行号、空行语义与失败行
 * @param text 多行输入
 * @returns 逐行分析结果
 */
export const analyzeDownloadInput = (text: string): DownloadInputLine[] => {
  const tooLarge = isDownloadInputTooLarge(text);
  const lines = tooLarge ? [] : text.split('\n');
  if (tooLarge || lines.length > MAX_DOWNLOAD_INPUT_LINES) {
    return [
      {
        line: 0,
        start: 0,
        end: text.length,
        raw: text,
        url: '',
        valid: false,
        analysis: {
          status: 'rejected',
          diagnostic: {
            reason: 'tooManySources',
            start: 0,
            end: text.length,
          },
        },
      },
    ];
  }
  // 容器型输入不能按行拆出看似合法的链接
  const unsupportedContainer = /^\s*(?:curl(?:\.exe)?\s|["[])/i.test(text);
  let offset = 0;
  return lines.flatMap((raw, line) => {
    const start = offset;
    offset += raw.length + 1;
    const input = raw.replace(/\r$/, '').replace(/^ +| +$/g, '');
    if (input === '') {
      return [];
    }
    const url = input.includes('\t')
      ? input
      : (infoHashToMagnetUri(input) ?? input);
    const analysis: DownloadSourceAnalysis = unsupportedContainer
      ? {
          status: 'rejected',
          diagnostic: {
            reason: 'unsupportedInput',
            start: 0,
            end: raw.length,
          },
        }
      : analyzeDownloadSource(url);
    return [
      {
        line,
        start,
        end: start + raw.length,
        raw,
        url: analysis.status === 'accepted' ? analysis.sourceUrl : url,
        valid: analysis.status === 'accepted',
        analysis,
      },
    ];
  });
};
