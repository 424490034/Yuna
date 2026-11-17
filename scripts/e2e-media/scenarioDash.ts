import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMediaKeyFetcher } from '../../src/main/utils/downloadBridge/mediaKeyFetcher';
import { runSegmentPipeline } from '../../src/main/utils/downloadBridge/mediaSegmentPipeline';
import { createSegmentPollScheduler } from '../../src/main/utils/downloadBridge/mediaSegmentEngine';
import type { MediaSegmentEngine } from '../../src/main/utils/downloadBridge/mediaSegmentEngine';
import type { SegmentDownloadProgress } from '../../src/main/utils/downloadBridge/mediaSegmentDispatcherTypes';
import { HttpRangeSegmentEngine } from '../../src/main/utils/downloadBridge/httpRangeSegmentEngine';
import { HybridSegmentEngine } from '../../src/main/utils/downloadBridge/hybridSegmentEngine';
import {
  DASH_INIT_BYTES,
  DASH_SEGMENT_BYTES,
  DASH_SEGMENT_COUNT,
  dashExpectedBytes,
} from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/fixtures';
import type { FixtureServer } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/server';
import { resolveMediaPlan } from '../../src/main/utils/mediaDownload/mediaPlan';
import { SegmentDecryptor } from '../../src/main/utils/mediaDownload/segmentDecryptor';
import { Reporter, assert, withTimeout } from './assertions';

/** DASH 场景参数 */
export interface DashScenarioOptions {
  /** 本地媒体服务 */
  server: FixtureServer;
  /** 结果记录器 */
  reporter: Reporter;
  /** 可选 aria2 引擎，用于验证混合路由 */
  aria2Engine?: MediaSegmentEngine;
}

/**
 * 执行 DASH 字节范围场景
 * 通过 E2E 引擎真实发起 Range 请求并校验组装顺序
 * @param options 场景参数
 * @returns 场景摘要
 */
export const runDashScenario = async (
  options: DashScenarioOptions,
): Promise<string> => {
  const { server, reporter, aria2Engine } = options;
  let planSummary = '';
  const plan = await reporter.step(
    'DASH 清单解析（SegmentList 字节范围）',
    async () => {
      const resolved = await resolveMediaPlan(
        `${server.baseUrl}/dash/manifest.mpd`,
        'dash',
        { guardUrl: async () => undefined },
      );
      assert(resolved.kind === 'dash', `媒体类型异常：${resolved.kind}`);
      assert(resolved.tracks.length === 1, 'DASH 轨道数量异常');
      const track = resolved.tracks[0];
      assert(track.role === 'video', `DASH 轨道角色异常：${track.role}`);
      assert(track.init?.range?.offset === 0, 'DASH 初始化分片范围异常');
      assert(
        track.init?.range?.length === DASH_INIT_BYTES,
        'DASH 初始化分片长度异常',
      );
      assert(
        track.segments.length === DASH_SEGMENT_COUNT,
        `DASH 分片数量异常：${track.segments.length}`,
      );
      track.segments.forEach((segment, index) => {
        const expectedOffset = DASH_INIT_BYTES + index * DASH_SEGMENT_BYTES;
        assert(
          segment.range?.offset === expectedOffset &&
            segment.range.length === DASH_SEGMENT_BYTES,
          `第 ${index} 片范围异常：${JSON.stringify(segment.range)}`,
        );
        assert(segment.sequence === index, `第 ${index} 片序号异常`);
      });
      planSummary = `初始化 ${DASH_INIT_BYTES} 字节 + ${DASH_SEGMENT_COUNT} 片 × ${DASH_SEGMENT_BYTES} 字节`;
      return resolved;
    },
  );

  const progressLog: SegmentDownloadProgress[] = [];
  const rangeEngine = new HttpRangeSegmentEngine();
  const engine = aria2Engine
    ? new HybridSegmentEngine(aria2Engine, rangeEngine)
    : rangeEngine;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-e2e-dash-'));
  try {
    const assembled = await reporter.step(
      'DASH 真实 HTTP Range 下载与组装',
      async () => {
        const pipeline = runSegmentPipeline({
          plan,
          engine,
          tempDir,
          headers: {},
          concurrency: 2,
          retries: 0,
          pollScheduler: createSegmentPollScheduler(25),
          decryptor: new SegmentDecryptor(createMediaKeyFetcher({}, 64 * 1024)),
          onDownloaders: () => undefined,
          onProgress: (progress) => {
            progressLog.push(progress);
          },
          isActive: () => true,
        });
        const result = await withTimeout(pipeline, 30_000, 'DASH 下载完成');
        const bytes = fs.readFileSync(result.videoPath);
        assert(
          bytes.equals(dashExpectedBytes()),
          `DASH 组装内容不一致（实际 ${bytes.length} 字节）`,
        );
        const last = progressLog[progressLog.length - 1];
        assert(last.fraction === 1, `DASH 最终进度异常：${last.fraction}`);
        assert(
          last.completedParts === DASH_SEGMENT_COUNT + 1,
          `DASH 完成分片数异常：${last.completedParts}`,
        );
        return bytes.length;
      },
    );

    await reporter.step('DASH Range 请求校验', async () => {
      const bundleRequests = server.requests.filter(
        (item) => item.path === '/dash/bundle.bin',
      );
      assert(
        bundleRequests.length === DASH_SEGMENT_COUNT + 1,
        `bundle 请求次数异常：${bundleRequests.length}`,
      );
      const ranges = new Set<string>();
      for (const request of bundleRequests) {
        assert(request.range !== null, '存在无 Range 头的 bundle 请求');
        assert(request.status === 206, `Range 响应状态异常：${request.status}`);
        ranges.add(request.range);
      }
      const initRange = `bytes=0-${DASH_INIT_BYTES - 1}`;
      assert(ranges.has(initRange), `初始化分片缺少 Range：${initRange}`);
      const firstSegment = `bytes=${DASH_INIT_BYTES}-${
        DASH_INIT_BYTES + DASH_SEGMENT_BYTES - 1
      }`;
      assert(ranges.has(firstSegment), `首片缺少 Range：${firstSegment}`);
      return `${bundleRequests.length} 次 206，Range 全部命中`;
    });

    return `${planSummary}；${assembled} 字节通过 Range 下载并组装`;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
};
