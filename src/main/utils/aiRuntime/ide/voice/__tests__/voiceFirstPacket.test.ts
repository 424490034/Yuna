/**
 * 首包测量：用可控本地 24kHz WAV 测播放进程启动到首包下发的真实耗时
 *
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { encodeWav } from '../ttsEngines/ttsWav';
import { playWavFile, stopWavPlayback } from '../ttsEngines/playAudio';

/** 首包上限（毫秒） */
const FIRST_PACKET_BUDGET_MS = 1500;

describe('本地音频首包', () => {
  it('可控 24kHz WAV 在预算内启动播放', async () => {
    const filePath = path.join(os.tmpdir(), `yuna-first-packet-${process.pid}.wav`);
    // info 0.5 秒静音样本：可控、无外部依赖，只测播放链路启动
    const samples = new Float32Array(12_000);
    await fs.promises.writeFile(filePath, encodeWav(samples, 24_000, 100));

    const startedAt = performance.now();
    let firstPacketAt = Number.POSITIVE_INFINITY;
    try {
      const playback = playWavFile(filePath, {
        onStart: () => {
          firstPacketAt = performance.now();
        },
      });
      // info 首包到达即停止，避免测试等待整段音频
      await new Promise<void>((resolve, reject) => {
        const poll = setInterval(() => {
          if (Number.isFinite(firstPacketAt)) {
            clearInterval(poll);
            clearTimeout(timeout);
            resolve();
          }
        }, 5);
        const timeout = setTimeout(() => {
          clearInterval(poll);
          reject(new Error('首包超时'));
        }, FIRST_PACKET_BUDGET_MS);
      });
      stopWavPlayback();
      await playback.catch(() => undefined);
    } finally {
      await fs.promises.unlink(filePath).catch(() => undefined);
    }

    const elapsedMs = firstPacketAt - startedAt;
    // info 真实数值写入测试输出，便于证据文档引用
    console.info(`[voice-first-packet] ${elapsedMs.toFixed(1)}ms`);
    expect(elapsedMs).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(FIRST_PACKET_BUDGET_MS);
  }, 10_000);
});
