/**
 * 压缩方法顺序单测：默认顺序、非法值过滤、去重与能力过滤。
 */
import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_IDE_COMPACTION_METHOD_ORDER,
  isManualIdeCompactionMethod,
  planIdeCompactionMethods,
  resolveIdeCompactionMethodOrder,
} from '../compactionMethodOrderCore';

describe('resolveIdeCompactionMethodOrder', () => {
  it('缺失配置回退默认顺序', () => {
    expect(resolveIdeCompactionMethodOrder(undefined)).toEqual([
      ...DEFAULT_IDE_COMPACTION_METHOD_ORDER,
    ]);
  });

  it('过滤非法值并去重，保持首次出现顺序', () => {
    expect(
      resolveIdeCompactionMethodOrder(['shake', 'unknown', 'remote', 'shake', 42]),
    ).toEqual(['shake', 'remote']);
  });

  it('空数组回退默认顺序', () => {
    expect(resolveIdeCompactionMethodOrder([])).toEqual([
      ...DEFAULT_IDE_COMPACTION_METHOD_ORDER,
    ]);
  });
});

describe('planIdeCompactionMethods', () => {
  it('按能力剔除 remote 与 snapcompact', () => {
    expect(
      planIdeCompactionMethods(DEFAULT_IDE_COMPACTION_METHOD_ORDER, {
        remote: false,
        snapcompact: false,
      }),
    ).toEqual(['handoff', 'shake', 'soft']);
  });

  it('能力可用时保留全部方法', () => {
    expect(
      planIdeCompactionMethods(DEFAULT_IDE_COMPACTION_METHOD_ORDER, {
        remote: true,
        snapcompact: true,
      }),
    ).toEqual([...DEFAULT_IDE_COMPACTION_METHOD_ORDER]);
  });
});

describe('isManualIdeCompactionMethod', () => {
  it('仅 remote / snapcompact / soft 可在手动 /compact 中执行', () => {
    expect(isManualIdeCompactionMethod('remote')).toBe(true);
    expect(isManualIdeCompactionMethod('snapcompact')).toBe(true);
    expect(isManualIdeCompactionMethod('soft')).toBe(true);
    expect(isManualIdeCompactionMethod('handoff')).toBe(false);
    expect(isManualIdeCompactionMethod('shake')).toBe(false);
  });
});
