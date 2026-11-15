/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveMediaPlan } from '../../mediaDownload/mediaPlan';
import { SegmentDecryptor } from '../../mediaDownload/segmentDecryptor';
import { createMediaKeyFetcher } from '../mediaKeyFetcher';
import { createSegmentPollScheduler } from '../mediaSegmentEngine';
import { runSegmentPipeline } from '../mediaSegmentPipeline';
import { FetchSegmentEngine } from './helpers/mediaE2e/fetchSegmentEngine';
import { HLS_SEGMENT_COUNT, hlsExpectedBytes } from './helpers/mediaE2e/fixtures';
import {
  startFixtureServer,
  type FixtureServer,
} from './helpers/mediaE2e/server';

/** 未显式开启时跳过网络集成用例 */
const describeNetwork =
  process.env.YUNA_E2E_MEDIA === '1' ? describe : describe.skip;

/** 当前用例的服务 */
let fixture: FixtureServer | null = null;

afterEach(async () => {
  if (fixture) {
    await fixture.close();
    fixture = null;
  }
});

describeNetwork('媒体分段网络链路', () => {
  it(
    '通过真实 HTTP 下载 HLS 分片并完成 AES-128 解密组装',
    async () => {
      fixture = await startFixtureServer();
      const plan = await resolveMediaPlan(
        `${fixture.baseUrl}/hls/master.m3u8`,
        'hls',
        { guardUrl: async () => undefined },
      );
      expect(plan.tracks).toHaveLength(1);
      expect(plan.tracks[0].segments).toHaveLength(HLS_SEGMENT_COUNT);

      const engine = new FetchSegmentEngine();
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-e2e-jest-'));
      try {
        const result = await runSegmentPipeline({
          plan,
          engine,
          tempDir,
          headers: {},
          concurrency: 2,
          retries: 0,
          pollScheduler: createSegmentPollScheduler(20),
          decryptor: new SegmentDecryptor(createMediaKeyFetcher({}, 64 * 1024)),
          onDownloaders: () => undefined,
          onProgress: () => undefined,
          isActive: () => true,
        });
        const assembled = fs.readFileSync(result.videoPath);
        expect(assembled.equals(hlsExpectedBytes())).toBe(true);

        const segmentRequests = fixture.requests.filter((item) =>
          /^\/hls\/seg-\d+\.mp4$/.test(item.path),
        );
        expect(segmentRequests).toHaveLength(HLS_SEGMENT_COUNT);
        expect(
          segmentRequests.every(
            (item) => item.status === 200 && item.range === null,
          ),
        ).toBe(true);
        expect(
          fixture.requests.some((item) => item.path === '/hls/key.bin'),
        ).toBe(true);
      } finally {
        engine.stop();
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    },
    30_000,
  );
});
