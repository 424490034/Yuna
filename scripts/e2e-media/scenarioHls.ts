import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMediaKeyFetcher } from '../../src/main/utils/downloadBridge/mediaKeyFetcher';
import { runSegmentPipeline } from '../../src/main/utils/downloadBridge/mediaSegmentPipeline';
import { createSegmentPollScheduler } from '../../src/main/utils/downloadBridge/mediaSegmentEngine';
import type { SegmentDownloader } from '../../src/main/utils/downloadBridge/mediaSegmentDownloader';
import type { SegmentDownloadProgress } from '../../src/main/utils/downloadBridge/mediaSegmentDispatcherTypes';
import type { MediaSegmentEngine } from '../../src/main/utils/downloadBridge/mediaSegmentEngine';
import { resolveMediaPlan } from '../../src/main/utils/mediaDownload/mediaPlan';
import { SegmentDecryptor } from '../../src/main/utils/mediaDownload/segmentDecryptor';
import {
  HLS_SEGMENT_COUNT,
  HLS_START_SEQUENCE,
  hlsExpectedBytes,
} from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/fixtures';
import type { FixtureServer } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/server';
import type { MediaDownloadPlan } from '../../src/main/utils/mediaDownload/types';
import { Reporter, assert, delay, waitFor, withTimeout } from './assertions';

/** HLS 场景参数 */
export interface HlsScenarioOptions {
  /** 本地媒体服务 */
  server: FixtureServer;
  /** aria2 分片引擎 */
  engine: MediaSegmentEngine;
  /** 结果记录器 */
  reporter: Reporter;
}

/**
 * 执行 HLS 真实传输场景
 * 覆盖主清单变体选择、AES-128 解密、aria2 暂停恢复与按序组装
 * @param options 场景参数
 * @returns 场景摘要
 */
export const runHlsScenario = async (
  options: HlsScenarioOptions,
): Promise<{ plan: MediaDownloadPlan; summary: string }> => {
  const { server, engine, reporter } = options;
  let planSummary = '';
  const plan = await reporter.step(
    'HLS 清单解析（主清单 → 最高码率 → AES-128）',
    async () => {
      const resolved = await resolveMediaPlan(
        `${server.baseUrl}/hls/master.m3u8`,
        'hls',
        { guardUrl: async () => undefined },
      );
      assert(resolved.kind === 'hls', `媒体类型异常：${resolved.kind}`);
      assert(resolved.tracks.length === 1, 'HLS 轨道数量异常');
      const track = resolved.tracks[0];
      assert(track.role === 'combined', `轨道角色异常：${track.role}`);
      assert(track.container === 'mp4', `轨道容器异常：${track.container}`);
      assert(track.init !== undefined, 'HLS 缺少初始化分片');
      assert(
        track.segments.length === HLS_SEGMENT_COUNT,
        `HLS 分片数量异常：${track.segments.length}`,
      );
      track.segments.forEach((segment, index) => {
        assert(
          segment.key?.uri.endsWith('/hls/key.bin') === true,
          `第 ${index} 片缺少 AES-128 密钥地址`,
        );
        assert(
          segment.sequence === HLS_START_SEQUENCE + index,
          `第 ${index} 片序号异常：${String(segment.sequence)}`,
        );
      });
      assert(resolved.title.includes('1080'), `未选择最高码率变体：${resolved.title}`);
      assert(resolved.durationMs === HLS_SEGMENT_COUNT * 2000, 'HLS 时长异常');
      planSummary = `分片 ${track.segments.length} 个、时长 ${resolved.durationMs}ms、序号 ${HLS_START_SEQUENCE} 起`;
      return resolved;
    },
  );

  const progressLog: SegmentDownloadProgress[] = [];
  let downloaders: SegmentDownloader[] = [];
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-e2e-hls-'));
  let pauseSummary = '';
  const pipeline = runSegmentPipeline({
    plan,
    engine,
    tempDir,
    headers: {},
    concurrency: 2,
    retries: 1,
    pollScheduler: createSegmentPollScheduler(80),
    decryptor: new SegmentDecryptor(createMediaKeyFetcher({}, 64 * 1024)),
    onDownloaders: (items) => {
      downloaders = items;
    },
    onProgress: (progress) => {
      progressLog.push(progress);
    },
    isActive: () => true,
  });
  let pipelineError = '';
  void pipeline.catch((error: unknown) => {
    pipelineError = error instanceof Error ? error.message : String(error);
  });
  try {
    await reporter.step('HLS aria2 真实传输与暂停 / 恢复', async () => {
      await waitFor(
        () => {
          if (pipelineError) {
            throw new Error(`HLS 下载提前失败：${pipelineError}`);
          }
          return (
            downloaders.length > 0 &&
            progressLog.some((item) => item.downloadedBytes > 0)
          );
        },
        20_000,
        'aria2 开始下载 HLS 分片',
      );
      const beforePause = progressLog[progressLog.length - 1];
      assert(
        beforePause.fraction < 1,
        'aria2 下载速度过快，未能在完成前暂停',
      );
      assert(await downloaders[0].pause(), 'HLS 暂停未生效');
      await delay(250);
      const paused = progressLog[progressLog.length - 1];
      await delay(600);
      const stable = progressLog[progressLog.length - 1];
      assert(
        paused.downloadedBytes === stable.downloadedBytes,
        `暂停后下载字节仍增长：${paused.downloadedBytes} → ${stable.downloadedBytes}`,
      );
      assert(
        paused.completedParts === stable.completedParts,
        '暂停后完成分片数仍增长',
      );
      assert(await downloaders[0].resume(), 'HLS 恢复未生效');
      const result = await withTimeout(pipeline, 60_000, 'HLS 下载完成');
      const assembled = fs.readFileSync(result.videoPath);
      assert(
        assembled.equals(hlsExpectedBytes()),
        `HLS 解密组装内容不一致（实际 ${assembled.length} 字节）`,
      );
      const last = progressLog[progressLog.length - 1];
      assert(last.fraction === 1, `HLS 最终进度异常：${last.fraction}`);
      assert(
        last.completedParts === HLS_SEGMENT_COUNT + 1,
        `HLS 完成分片数异常：${last.completedParts}`,
      );
      pauseSummary = `暂停时 ${paused.downloadedBytes} 字节 / ${paused.completedParts} 片，恢复后 ${assembled.length} 字节`;
      return `${pauseSummary}，总进度 ${Math.round(last.fraction * 100)}%`;
    });

    await reporter.step('HLS HTTP 请求与解密顺序校验', async () => {
      const hits = (target: string): number =>
        server.requests.filter((item) => item.path === target).length;
      assert(hits('/hls/master.m3u8') === 1, '主清单请求次数异常');
      assert(
        hits('/hls/media-1080.m3u8') === 1,
        `最高码率清单请求次数异常：${hits('/hls/media-1080.m3u8')}`,
      );
      assert(
        hits('/hls/media-720.m3u8') === 0,
        '低码率清单被错误请求',
      );
      for (let index = 0; index < HLS_SEGMENT_COUNT; index += 1) {
        const matched = server.requests.filter(
          (item) =>
            item.path === `/hls/seg-${index}.mp4` &&
            item.status === 200 &&
            item.range === null,
        );
        assert(matched.length > 0, `第 ${index} 片未通过普通 HTTP 下载`);
      }
      assert(hits('/hls/key.bin') >= 1, 'AES-128 密钥未被 HTTP 拉取');
      return `清单 2 次、分片 ${HLS_SEGMENT_COUNT} 次、密钥 ${hits('/hls/key.bin')} 次，均命中真实 HTTP`;
    });
  } finally {
    await Promise.allSettled(downloaders.map((item) => item.cancel()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  return { plan, summary: `${planSummary}；${pauseSummary}` };
};
