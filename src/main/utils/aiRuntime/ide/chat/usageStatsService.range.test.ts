/**
 * usageStatsService range read wiring test: write marks dirty, range read rescans raw rows.
 */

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
});
