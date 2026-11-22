/**
 * usageStatsService range read wiring test: write marks dirty, range read rescans raw rows.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  clearIdeUsageStore,
  overrideUsageSettingReaderForTest,
  readUsageStatsRange,
  recordUsageEvent,
} from './usageStatsService';
import { HOUR_MS } from '../stats/usageRollupCore';

const NOW = Date.now();
/** Current hour bucket start */
const HOUR0 = NOW - (NOW % HOUR_MS);

describe('usageStatsService range query', () => {
  beforeEach(() => {
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
    clearIdeUsageStore();
  });

  afterAll(() => {
    overrideUsageSettingReaderForTest(null);
    clearIdeUsageStore();
  });

  it('rescans raw rows before persistence', () => {
    recordUsageEvent({ at: HOUR0 + 1, modelId: 'm', input: 10, output: 5 });
    recordUsageEvent({ at: HOUR0 + 2, modelId: 'm', input: 20, output: 15 });
    const result = readUsageStatsRange(HOUR0, HOUR0 + HOUR_MS - 1);
    expect(result.facts.requests).toBe(2);
    expect(result.facts.inputTokens).toBe(30);
    expect(result.facts.outputTokens).toBe(20);
    expect(result.dirtyHoursInRange).toEqual([HOUR0]);
    expect(result.exact).toBe(true);
  });

  it('ignores dirty hours outside range', () => {
    recordUsageEvent({ at: HOUR0 + HOUR_MS + 1, modelId: 'm', input: 7, output: 7 });
    const result = readUsageStatsRange(HOUR0, HOUR0 + HOUR_MS - 1);
    expect(result.facts.requests).toBe(0);
    expect(result.dirtyHoursInRange).toEqual([]);
    expect(result.exact).toBe(true);
  });

  it('computes derived metrics from range facts', () => {
    recordUsageEvent({
      at: HOUR0 + 1,
      modelId: 'm',
      input: 100,
      output: 20,
      cacheRead: 50,
      cacheWrite: 10,
    });
    const result = readUsageStatsRange(HOUR0, HOUR0 + HOUR_MS - 1);
    expect(result.metrics.cacheRate).toBe(50);
    expect(result.metrics.errorRate).toBe(0);
  });

  it('范围边界包含首尾小时，排除相邻小时事件', () => {
    recordUsageEvent({ at: HOUR0, modelId: 'm', input: 1 });
    recordUsageEvent({ at: HOUR0 + HOUR_MS - 1, modelId: 'm', input: 2 });
    recordUsageEvent({ at: HOUR0 - 1, modelId: 'm', input: 100 });
    recordUsageEvent({ at: HOUR0 + HOUR_MS, modelId: 'm', input: 200 });
    const result = readUsageStatsRange(HOUR0, HOUR0 + HOUR_MS - 1);
    expect(result.facts.requests).toBe(2);
    expect(result.facts.inputTokens).toBe(3);
  });

  it('side channel 聚合随范围返回：会话轮次不入列', () => {
    recordUsageEvent({ at: HOUR0 + 1, modelId: 'main', purpose: 'turn', input: 100 });
    recordUsageEvent({ at: HOUR0 + 2, modelId: 'tiny', purpose: 'title', input: 10 });
    recordUsageEvent({ at: HOUR0 + 3, modelId: 'warm', purpose: 'cache-warm', input: 9 });
    const result = readUsageStatsRange(HOUR0, HOUR0 + HOUR_MS - 1);
    expect(result.sideChannels.map((row) => row.category)).toEqual(['cache', 'title']);
    expect(result.sideChannels.find((row) => row.category === 'title')).toMatchObject({
      requests: 1,
      inputTokens: 10,
      decision: false,
    });
    expect(result.facts.requests).toBe(3);
  });

  it('损坏快照按空数据读取，不抛错', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-usage-corrupt-'));
    try {
      fs.writeFileSync(path.join(tempDir, 'usage-stats.json'), '{broken', 'utf8');
      overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: tempDir }));
      clearIdeUsageStore();
      const result = readUsageStatsRange(HOUR0, HOUR0 + HOUR_MS - 1);
      expect(result.facts.requests).toBe(0);
      expect(result.sideChannels).toEqual([]);
    } finally {
      overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
      clearIdeUsageStore();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
