/**
 * minimizer 安全压缩单测 — 锚点保留、收益阈值、结构不破坏与上限。
 */

import { applyFilter } from '../minimizer/filters';
import { compressSafely } from '../minimizer/safeCompress';

/** 构造重复日志（超过最小收益判断所需的规模） */
function repeatedLog(lines: number): string {
  const rows: string[] = [];
  for (let i = 0; i < lines; i += 1) {
    rows.push('2026-01-01T00:00:00.000Z INFO worker idle');
  }
  return `${rows.join('\n')}\n`;
}

describe('compressSafely（通用安全压缩）', () => {
  it('折叠连续重复行与多余空白行', () => {
    const input = `${repeatedLog(40)}\n\n\n\ntail line\n`;
    const result = compressSafely(input);
    expect(result.changed).toBe(true);
    expect(result.text).toContain('INFO worker idle (×40)');
    expect(result.text).not.toContain('\n\n\n');
    expect(result.text).toContain('tail line');
  });

  it('保留路径、行号与错误码锚点', () => {
    const input = `${repeatedLog(60)}src/renderer/app.ts:42:7 error TS2345: bad argument\nD:\\repo\\src\\main.ts:9 error EACCES\n`;
    const result = compressSafely(input);
    expect(result.changed).toBe(true);
    expect(result.text).toContain('src/renderer/app.ts:42:7 error TS2345');
    expect(result.text).toContain('D:\\repo\\src\\main.ts:9 error EACCES');
  });

  it('收益不足时原样返回', () => {
    const input = 'alpha\nbravo\ncharlie\n';
    const result = compressSafely(input);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(input);
  });

  it('可解析 JSON 结构原样返回', () => {
    const input = `${JSON.stringify({ path: 'src/a.ts', line: 1, ok: true }, null, 2)}\n`;
    const result = compressSafely(input);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(input);
  });

  it('统一 diff 结构原样返回（交由 git 策略处理）', () => {
    const input = `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n context\n${repeatedLog(40)}`;
    const result = compressSafely(input);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(input);
  });

  it('超过上限时按首尾保留并标记省略行数', () => {
    const rows = Array.from({ length: 120 }, (_, index) => `row-${index}`);
    const input = `${rows.join('\n')}\n`;
    const result = compressSafely(input, { maxLines: 40, minSavingRatio: 0.1, minInputChars: 10 });
    expect(result.changed).toBe(true);
    expect(result.text.split('\n').length).toBeLessThanOrEqual(41);
    expect(result.text).toContain('ln elided');
  });
});

describe('通用策略接入安全压缩', () => {
  it('generic 日志压缩后仍保留错误锚点', () => {
    const input = `${repeatedLog(80)}error: src/main/app.ts:12:3 failed with EIO\n`;
    const result = applyFilter({ program: 'python', command: 'python app.py' }, input, 0);
    expect(result.changed).toBe(true);
    expect(result.text).toContain('src/main/app.ts:12:3');
    expect(result.text).toContain('EIO');
  });

  it('jq 输出为 JSON 时不改写结构', () => {
    const input = `${JSON.stringify({ items: Array.from({ length: 200 }, (_, i) => i) })}\n`;
    const result = applyFilter({ program: 'jq', command: 'jq .' }, input, 0);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(input);
  });
});
