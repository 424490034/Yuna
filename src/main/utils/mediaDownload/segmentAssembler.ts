import { createReadStream, createWriteStream, rmSync } from 'node:fs';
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
  const writeStream = createWriteStream(outputPath);
  const complete = new Promise<void>((resolve, reject) => {
    writeStream.on('close', () => resolve());
    writeStream.on('error', reject);
  });
  try {
    if (initPath) {
      await pipeline(createReadStream(initPath), writeStream, { end: false });
    }
    for (const partPath of partPaths) {
      await pipeline(createReadStream(partPath), writeStream, { end: false });
    }
    writeStream.end();
    await complete;
  } catch (error) {
    writeStream.destroy();
    rmSync(outputPath, { force: true });
    throw error;
  }
};
