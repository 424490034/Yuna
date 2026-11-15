import fs from 'node:fs';
import {
  parseIvHex,
  sequenceIv,
  type SegmentDecryptor,
} from '../mediaDownload/segmentDecryptor';
import type {
  MediaSegmentPlan,
  MediaTrackPlan,
} from '../mediaDownload/types';

/** 解密并发数 */
const DECRYPT_CONCURRENCY = 8;

/**
 * 读取分片初始向量
 * @param segment 分片
 * @param fallback 回退序号
 * @returns 初始向量
 */
const resolveIv = (segment: MediaSegmentPlan, fallback: number): Buffer =>
  segment.key?.iv
    ? parseIvHex(segment.key.iv)
    : sequenceIv(segment.sequence ?? fallback);

/**
 * 解密单个文件
 * @param filePath 文件路径
 * @param segment 分片
 * @param fallback 回退序号
 * @param decryptor 解密器
 */
const decryptFile = async (
  filePath: string,
  segment: MediaSegmentPlan,
  fallback: number,
  decryptor: SegmentDecryptor,
): Promise<void> => {
  if (!segment.key) {
    return;
  }
  const key = await decryptor.getKey(segment.key.uri);
  const ciphertext = await fs.promises.readFile(filePath);
  const plaintext = decryptor.decrypt(
    ciphertext,
    key,
    resolveIv(segment, fallback),
  );
  await fs.promises.writeFile(filePath, plaintext);
};

/**
 * 解密整条轨道的分片
 * @param track 轨道
 * @param result 下载结果
 * @param decryptor 解密器
 */
export const decryptTrack = async (
  track: MediaTrackPlan,
  result: { initPath?: string; partPaths: string[] },
  decryptor: SegmentDecryptor,
): Promise<void> => {
  if (track.init && result.initPath) {
    await decryptFile(
      result.initPath,
      track.init,
      track.init.sequence ?? 0,
      decryptor,
    );
  }
  for (
    let start = 0;
    start < track.segments.length;
    start += DECRYPT_CONCURRENCY
  ) {
    const chunk = track.segments.slice(start, start + DECRYPT_CONCURRENCY);
    await Promise.all(
      chunk.map(async (segment, offset) => {
        const partPath = result.partPaths[start + offset];
        if (partPath) {
          await decryptFile(
            partPath,
            segment,
            segment.sequence ?? start + offset,
            decryptor,
          );
        }
      }),
    );
  }
};
