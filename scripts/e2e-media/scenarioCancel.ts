import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTaskOps } from '../../src/main/utils/downloadBridge/mediaDownloadTaskOps';
import { createSegmentPollScheduler } from '../../src/main/utils/downloadBridge/mediaSegmentEngine';
import type { RuntimeTask } from '../../src/main/utils/downloadBridge/mediaRuntimeTask';
import type { MediaDownloadPlan } from '../../src/main/utils/mediaDownload/types';
import { FetchSegmentEngine } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/fetchSegmentEngine';
import type { FixtureServer } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/server';
import { Reporter, assert, delay, waitFor } from './assertions';

/** 取消场景参数 */
export interface CancelScenarioOptions {
  /** 本地媒体服务 */
  server: FixtureServer;
  /** 已解析的 HLS 计划 */
  plan: MediaDownloadPlan;
  /** 结果记录器 */
  reporter: Reporter;
}

/**
 * 构造取消用例任务
 * @param dir 工作目录
 * @param manifestUrl 清单地址
 * @returns 运行时任务
 */
const buildTask = (dir: string, manifestUrl: string): RuntimeTask => ({
  id: 'e2e-cancel',
  url: manifestUrl,
  kind: 'hls',
  outputPath: path.join(dir, 'output.mp4'),
  filename: 'output.mp4',
  status: 'queued',
  downloadedBytes: 0,
  speed: '',
  progress: '',
  progressPercent: null,
  durationMs: 0,
  processedMs: 0,
  error: '',
  sourcePage: '',
  createdAt: Date.now(),
  finishedAt: 0,
  partPath: path.join(dir, 'output.part.mp4'),
  request: { url: manifestUrl, dir },
  retried: false,
  generation: 0,
});

/**
 * 执行取消清理场景
 * 通过生产任务操作触发取消，校验临时目录被删除
 * @param options 场景参数
 * @returns 场景摘要
 */
export const runCancelScenario = async (
  options: CancelScenarioOptions,
): Promise<string> => {
  const { server, plan, reporter } = options;
  const engine = new FetchSegmentEngine();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-e2e-cancel-'));
  const task = buildTask(workDir, `${server.baseUrl}/hls/master.m3u8`);
  try {
    const ops = createTaskOps({
      now: () => Date.now(),
      resolveFfmpeg: () => ({
        ffmpegPath: 'ffmpeg',
        ffmpegEnv: process.env,
      }),
      spawnProcess: () => {
        throw new Error('取消用例不应启动 FFmpeg');
      },
      children: new Map<string, ChildProcess>(),
      releaseReservation: () => undefined,
      persist: () => undefined,
      drainQueue: () => undefined,
      createSegmentEngine: () => engine,
      resolvePlan: async () => plan,
      segmentPollScheduler: createSegmentPollScheduler(60),
      segmentLimits: {
        concurrentSegments: 2,
        segmentRetries: 0,
        keyBytes: 64 * 1024,
      },
    });

    return await reporter.step('取消任务并清理临时文件', async () => {
      ops.launch(task, false);
      await waitFor(
        () => task.tempDir !== undefined && task.downloadedBytes > 0,
        15_000,
        '取消用例开始分段下载',
      );
      const tempDir = task.tempDir;
      assert(tempDir !== undefined, '任务未创建临时目录');
      assert(fs.existsSync(tempDir), '临时目录在取消前不存在');
      assert(
        (task.segmentDownloaders?.length ?? 0) > 0,
        '生产任务未注册分段下载器',
      );
      ops.finish(task, 'cancelled');
      await delay(250);
      assert(task.status === 'cancelled', `任务状态异常：${task.status}`);
      assert(task.tempDir === undefined, '任务仍持有临时目录引用');
      assert(!fs.existsSync(tempDir), '取消后临时目录未被清理');
      assert(
        (task.segmentDownloaders?.length ?? 0) === 0,
        '取消后下载器引用未清理',
      );
      return `下载中取消，临时目录 ${path.basename(tempDir)} 已删除`;
    });
  } finally {
    engine.stop();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};
