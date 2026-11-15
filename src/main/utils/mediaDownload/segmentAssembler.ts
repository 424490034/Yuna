import { createReadStream, createWriteStream, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** 分段组装参数 */
export interface AssembleSegmentsParams {
  /** 输出路径 */
  outputPath: string;
  /** 初始化分片路径 */
  initPath?: string;
  /** 按播放顺序排列的分片路径 */
  partPaths: string[];
}

/**
 * 按顺序拼接分片
 * @param params 组装参数
 */
export const assembleSegments = async (
  params: AssembleSegmentsParams,
): Promise<void> => {
  const { outputPath, initPath, partPaths } = params;
  const sources = initPath ? [initPath, ...partPaths] : partPaths;
  const readAll = async function* (): AsyncGenerator<Buffer> {
    for (const source of sources) {
      for await (const chunk of createReadStream(source)) {
        yield chunk as Buffer;
      }
    }
  };
  try {
    await pipeline(Readable.from(readAll()), createWriteStream(outputPath));
  } catch (error) {
    rmSync(outputPath, { force: true });
    throw error;
  }
};
