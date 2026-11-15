// info 本地媒体分段下载 E2E：清单解析 → 真实 HTTP 分段 → AES-128 解密 → 组装 → 暂停/恢复/取消
// info 运行：pnpm exec tsx scripts/e2e-media/run.ts

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFixtureServer } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/server';
import type { FixtureServer } from '../../src/main/utils/downloadBridge/__tests__/helpers/mediaE2e/server';
import { Reporter } from './assertions';
import { resolveAria2Binary, startAria2, type Aria2Session } from './aria2Engine';
import { probeAria2Range } from './scenarioRangeProbe';
import { runCancelScenario } from './scenarioCancel';
import { runDashScenario } from './scenarioDash';
import { runHlsScenario } from './scenarioHls';

/**
 * 打印结果摘要
 * @param reporter 记录器
 * @param failure 失败原因
 */
const printSummary = (reporter: Reporter, failure: unknown): void => {
  console.log('\n=== E2E 媒体分段下载结果 ===');
  for (const record of reporter.records) {
    const duration = record.durationMs > 0 ? ` (${record.durationMs}ms)` : '';
    const detail = record.detail ? ` - ${record.detail}` : '';
    console.log(`${record.ok ? 'PASS' : 'FAIL'}  ${record.name}${duration}${detail}`);
  }
  const passed = reporter.records.filter((item) => item.ok).length;
  console.log(
    `\n合计 ${reporter.records.length} 项，通过 ${passed} 项，耗时 ${
      Date.now() - reporter.startedAt
    }ms`,
  );
  console.log(
    '覆盖：HLS 主清单/媒体清单解析、真实 HTTP 分片、AES-128 解密、按序组装、aria2 真实传输与暂停/恢复、DASH SegmentList Range 下载、取消后临时目录清理。',
  );
  console.log(
    '说明：DASH 字节范围分片由 HTTP Range 引擎处理，aria2 负责普通分片；FFmpeg 封装、浏览器与 nodeServer 接入未覆盖。',
  );
  if (failure) {
    console.error(
      `\nE2E 失败：${failure instanceof Error ? failure.message : String(failure)}`,
    );
    if (failure instanceof Error && failure.stack) {
      console.error(failure.stack);
    }
  }
};

/**
 * 执行完整 E2E
 * @returns 进程退出码
 */
const main = async (): Promise<number> => {
  const reporter = new Reporter();
  const servers: FixtureServer[] = [];
  let aria2: Aria2Session | null = null;
  let failure: unknown = null;
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-e2e-media-'));
  try {
    const hlsServer = await startFixtureServer({
      throttle: { chunkBytes: 8 * 1024, delayMs: 25 },
    });
    servers.push(hlsServer);
    const dashServer = await startFixtureServer();
    servers.push(dashServer);

    aria2 = await startAria2(workDir);
    console.log(
      `E2E 引擎：aria2 ${aria2.version}（${resolveAria2Binary()}）`,
    );

    const hls = await runHlsScenario({
      server: hlsServer,
      engine: aria2.engine,
      reporter,
    });
    console.log(`  HLS 场景：${hls.summary}`);

    const dash = await runDashScenario({
      server: dashServer,
      reporter,
      aria2Engine: aria2.engine,
    });
    console.log(`  DASH 场景：${dash}`);

    const probe = await probeAria2Range({
      server: dashServer,
      engine: aria2.engine,
    });
    reporter.note('诊断：aria2 对标准 Range 响应', probe);
    console.log(`  Range 诊断：${probe}`);

    const cancel = await runCancelScenario({
      server: hlsServer,
      plan: hls.plan,
      reporter,
    });
    console.log(`  取消场景：${cancel}`);
  } catch (error) {
    failure = error;
  } finally {
    if (aria2) {
      await aria2.stop();
    }
    for (const server of servers) {
      await server.close();
    }
    fs.rmSync(workDir, { recursive: true, force: true });
  }
  printSummary(reporter, failure);
  return failure ? 1 : 0;
};

void main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('E2E 未捕获异常：', error);
    process.exit(1);
  });
