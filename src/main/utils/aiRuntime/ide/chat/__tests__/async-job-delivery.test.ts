/**
 * @jest-environment node
 */
// info 后台结果正文裁剪纯函数：内联上限、头尾预览、artifact 指针

import {
  ASYNC_INLINE_RESULT_MAX_CHARS,
  ASYNC_PREVIEW_MAX_CHARS,
  ASYNC_PREVIEW_TAIL_CHARS,
  truncateAsyncResult,
} from '../async-job-delivery';

describe('truncateAsyncResult', () => {
  it('未超内联上限原样返回', () => {
    const result = 'x'.repeat(ASYNC_INLINE_RESULT_MAX_CHARS);
    const truncated = truncateAsyncResult(result);
    expect(truncated.truncated).toBe(false);
    expect(truncated.text).toBe(result);
  });

  it('超上限保留头/尾预览并附正文内 artifact 指针', () => {
    const result = `${'H'.repeat(13_000)}TAIL local://9.log`;
    const truncated = truncateAsyncResult(result);
    expect(truncated.truncated).toBe(true);
    expect(truncated.artifactUrl).toBe('local://9.log');
    expect(truncated.text).toContain('TAIL');
    expect(truncated.text).toContain('Full output: local://9.log');
    expect(truncated.text.length).toBeLessThan(
      ASYNC_PREVIEW_MAX_CHARS + ASYNC_PREVIEW_TAIL_CHARS + 200,
    );
  });

  it('调用方显式指针优先', () => {
    const truncated = truncateAsyncResult('z'.repeat(13_000), 'local://3.log');
    expect(truncated.artifactUrl).toBe('local://3.log');
    expect(truncated.text).toContain('Full output: local://3.log');
  });

  it('无指针时明确提示完整输出不可回读', () => {
    const truncated = truncateAsyncResult('z'.repeat(13_000));
    expect(truncated.artifactUrl).toBeUndefined();
    expect(truncated.text).toContain('完整输出未落盘');
  });
});
