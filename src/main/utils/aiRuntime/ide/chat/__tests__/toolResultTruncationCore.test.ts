// info 工具结果单遍截断单测：1MB 结果最终帽截断、原文仅扫描一次、有界输出
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { truncateAssistantPayloadToolResults } from '../assistantPayloadSpillCore';
import { buildMiddlePreview, PERSIST_HEAD_CHARS, PERSIST_TAIL_CHARS } from '../toolResultPreviewCore';
import {
  sliceMiddlePreviewSinglePass,
  truncateHeadSinglePass,
} from '../toolResultTruncationCore';
import * as toolOutputMetaCore from '../toolOutputMetaCore';

/** 生成约 1MB 的多行工具结果（每行 5 字符含换行） */
function makeLargeResult(): string {
  return 'line\n'.repeat(200_000);
}

/** 取 countLines 对指定长度原文的调用次数（用于证明原文未被重复扫描） */
function originalScanCalls(
  spy: { mock: { calls: ReadonlyArray<readonly [text: string]> } },
  length: number,
): number {
  return spy.mock.calls.filter((call) => call[0].length === length).length;
}

describe('truncateHeadSinglePass', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('1MB 结果截断到最终帽且仅扫描原文一次', () => {
    const spy = jest.spyOn(toolOutputMetaCore, 'countLines');
    const large = makeLargeResult();
    const result = truncateHeadSinglePass(large, 4_000);
    expect(result).not.toBeNull();
    expect(result!.body.length).toBe(4_000);
    expect(result!.meta.originalChars).toBe(large.length);
    expect(result!.meta.originalLines).toBe(large.split('\n').length);
    // info 原文只在单遍扫描中统计一次（保留片段内的行数属有界小扫描）
    expect(originalScanCalls(spy, large.length)).toBe(1);
  });

  it('未超最终帽时零改写返回 null', () => {
    expect(truncateHeadSinglePass('short', 4_000)).toBeNull();
  });
});

describe('sliceMiddlePreviewSinglePass', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('头尾片段按预算物化，原文仅扫描一次', () => {
    const spy = jest.spyOn(toolOutputMetaCore, 'countLines');
    const large = makeLargeResult();
    const result = sliceMiddlePreviewSinglePass({
      text: large,
      headChars: PERSIST_HEAD_CHARS,
      tailChars: PERSIST_TAIL_CHARS,
    });
    expect(result).not.toBeNull();
    expect(result!.head.length).toBe(PERSIST_HEAD_CHARS);
    expect(result!.tail.length).toBe(PERSIST_TAIL_CHARS);
    expect(result!.meta.originalLines).toBe(large.split('\n').length);
    expect(originalScanCalls(spy, large.length)).toBe(1);
  });
});

describe('落盘预览与载荷截断单遍化', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('buildMiddlePreview 对 1MB 结果仅扫描原文一次且输出有界', () => {
    const spy = jest.spyOn(toolOutputMetaCore, 'countLines');
    const large = makeLargeResult();
    const preview = buildMiddlePreview(large);
    expect(preview.preview.length).toBeLessThan(
      PERSIST_HEAD_CHARS + PERSIST_TAIL_CHARS + 2_000,
    );
    expect(originalScanCalls(spy, large.length)).toBe(1);
  });

  it('载荷内 1MB 工具结果单遍截断，输出远小于原结果', () => {
    const spy = jest.spyOn(toolOutputMetaCore, 'countLines');
    const large = makeLargeResult();
    const raw = JSON.stringify({
      parts: [{ type: 'tool', name: 'grep', result: large }],
    });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.truncated).toBe(1);
    expect(result.payload.length).toBeLessThan(raw.length);
    expect(result.payload.length).toBeLessThan(20_000);
    expect(originalScanCalls(spy, large.length)).toBe(1);
  });
});

