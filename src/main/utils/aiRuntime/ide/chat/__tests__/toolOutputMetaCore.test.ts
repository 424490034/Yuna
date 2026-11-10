// info toolOutputMetaCore 单测：统一截断元数据的方向/字符行数统计与提示格式
import {
  buildMiddleTruncateMeta,
  buildTruncateMeta,
  countLines,
  formatTruncateNotice,
  truncateToolOutput,
} from '../toolOutputMetaCore';

describe('countLines', () => {
  it('空串计 0 行，多行按换行切分', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a')).toBe(1);
    expect(countLines('a\nb\nc')).toBe(3);
    // info 尾部换行按切分语义多计一行（截断场景正文通常不残留尾换行，不影响区间可读性）
    expect(countLines('a\n')).toBe(2);
  });
});

describe('buildTruncateMeta', () => {
  it('head/tail 方向元数据字符与行数正确，省略量非负', () => {
    const original = 'l1\nl2\nl3\nl4';
    const kept = 'l1\nl2';
    const meta = buildTruncateMeta({ original, kept, direction: 'head' });
    expect(meta).toEqual({
      direction: 'head',
      keptChars: 5,
      originalChars: 11,
      omittedChars: 6,
      originalLines: 4,
      keptLines: 2,
    });
    // info 尾方向保留同样内容时省略量相同
    const tailMeta = buildTruncateMeta({ original, kept: 'l4', direction: 'tail' });
    expect(tailMeta.keptLines).toBe(1);
    expect(tailMeta.omittedChars).toBe(original.length - 2);
  });
});

describe('formatTruncateNotice', () => {
  it('head 方向提示包含保留区间与重读指引', () => {
    const notice = formatTruncateNotice(
      buildTruncateMeta({ original: 'a\nb\nc', kept: 'a\nb', direction: 'head' }),
    );
    expect(notice).toContain('head kept');
    expect(notice).toContain('first 3/5 chars');
    expect(notice).toContain('lines 1-2 of 3');
    expect(notice).toContain('tail omitted');
  });

  it('tail 方向提示包含保留的行号区间', () => {
    const notice = formatTruncateNotice(
      buildTruncateMeta({ original: 'a\nb\nc\nd\ne', kept: 'd\ne', direction: 'tail' }),
    );
    expect(notice).toContain('tail kept');
    expect(notice).toContain('last 3/9 chars');
    expect(notice).toContain('lines 4-5 of 5');
    expect(notice).toContain('head omitted');
  });

  it('middle 方向提示包含省略量与首尾保留说明', () => {
    const notice = formatTruncateNotice(
      buildTruncateMeta({ original: 'a\nb\nc', kept: 'a\nc', direction: 'middle' }),
    );
    expect(notice).toContain('middle omitted');
    expect(notice).toContain('kept head+tail 3/5 chars');
  });

  it('头尾分离的 middle 提示包含两端行号区间', () => {
    // 构造 5 行原文，头 2 行、尾 2 行，中段 1 行省略
    const original = 'l1\nl2\nl3\nl4\nl5';
    const meta = buildMiddleTruncateMeta({ original, head: 'l1\nl2', tail: 'l4\nl5' });
    expect(meta.headChars).toBe(5);
    expect(meta.headLines).toBe(2);
    expect(meta.tailChars).toBe(5);
    expect(meta.tailLines).toBe(2);
    expect(meta.omittedChars).toBe(original.length - 10);
    // 提示给出头段 1-2 与尾段 4-5 的准确区间
    const notice = formatTruncateNotice(meta);
    expect(notice).toContain('kept lines 1-2 and 4-5 of 5');
    expect(notice).toContain('full output saved to the path listed above');
  });
});

describe('truncateToolOutput', () => {
  it('未超上限返回 null（无需截断）', () => {
    expect(truncateToolOutput('short', 100, 'head')).toBeNull();
    expect(truncateToolOutput('short', 5, 'tail')).toBeNull();
  });

  it('head 方向截断保留前缀并附统一提示', () => {
    const result = truncateToolOutput('aaaa\nbbbb\ncccc', 9, 'head');
    expect(result).not.toBeNull();
    expect(result!.body).toBe('aaaa\nbbbb');
    expect(result!.notice).toContain('head kept');
    expect(result!.meta.keptChars).toBe(9);
  });

  it('tail 方向截断保留后缀并附统一提示', () => {
    const result = truncateToolOutput('aaaa\nbbbb\ncccc', 9, 'tail');
    expect(result).not.toBeNull();
    expect(result!.body).toBe('bbbb\ncccc');
    expect(result!.notice).toContain('tail kept');
    expect(result!.meta.keptLines).toBe(2);
  });
});
