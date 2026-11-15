import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MediaSegmentEngine } from '../../src/main/utils/downloadBridge/mediaSegmentEngine';
import type { FixtureServer } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/server';
import { DASH_INIT_BYTES, DASH_SEGMENT_BYTES } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/fixtures';
import { delay } from './assertions';

/** 范围探测参数 */
export interface RangeProbeOptions {
  /** 本地媒体服务 */
  server: FixtureServer;
  /** aria2 分片引擎 */
  engine: MediaSegmentEngine;
}

/**
 * 诊断 aria2 对标准 Range 响应的处理
 * 仅记录结论，不作为通过条件
 * @param options 探测参数
 * @returns 诊断结论
 */
export const probeAria2Range = async (
  options: RangeProbeOptions,
): Promise<string> => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-e2e-range-'));
  const range = `bytes=${DASH_INIT_BYTES}-${
    DASH_INIT_BYTES + DASH_SEGMENT_BYTES - 1
  }`;
  try {
    const gid = await options.engine.addUri({
      url: `${options.server.baseUrl}/dash/bundle.bin`,
      dir,
      out: 'probe.bin',
      headers: { range },
    });
    let status = 'unknown';
    let engineBytes = 0;
    const deadline = Date.now() + 8000;
    for (;;) {
      const snapshot = await options.engine.tellStatus(gid);
      if (snapshot) {
        status = snapshot.status;
        engineBytes = snapshot.completedLength;
        if (
          snapshot.status === 'complete' ||
          snapshot.status === 'error' ||
          snapshot.status === 'removed'
        ) {
          break;
        }
      }
      if (Date.now() > deadline) {
        status = `${status}（超时）`;
        break;
      }
      await delay(100);
    }
    await options.engine.remove(gid);
    const filePath = path.join(dir, 'probe.bin');
    const fileSize = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    const conclusion =
      status === 'complete'
        ? 'aria2 可完成标准 Range 分片'
        : 'aria2 在标准 206 + Content-Range 下无法完成 Range 分片（字节可能已落盘但任务状态异常）';
    return `Range=${range}，状态=${status}，引擎字节=${engineBytes}，落盘=${fileSize}；${conclusion}`;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};
