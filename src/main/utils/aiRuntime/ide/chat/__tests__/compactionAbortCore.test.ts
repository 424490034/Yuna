/** 原生压缩取消错误识别 */
import { CompactionAbortError, isCompactionAbort } from '../compactionAbortCore';

describe('原生压缩取消语义', () => {
  it('识别专用取消错误', () => {
    expect(isCompactionAbort(new CompactionAbortError())).toBe(true);
  });

  it('普通错误不视为取消', () => {
    expect(isCompactionAbort(new Error('network'))).toBe(false);
  });
});
