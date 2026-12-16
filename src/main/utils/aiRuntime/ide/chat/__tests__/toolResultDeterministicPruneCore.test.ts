/**
 * @jest-environment node
 */
/**
 * toolResultDeterministicPruneCore 用例：确定性工具结果中段裁剪原语。
 */
import {
  codePointLength,
  hasToolResultPruneMarker,
  measureToolResultTextChars,
  pruneToolResultContentBlocks,
  pruneToolResultText,
  resolveToolResultPruneConfig,
  TOOL_RESULT_PRUNE_DEFAULTS,
  TOOL_RESULT_PRUNE_MARKER,
} from '../toolResultDeterministicPruneCore';

describe('toolResultDeterministicPruneCore 配置解析', () => {
  it('缺省档为 8192 / 4096 / 1024', () => {
    expect(TOOL_RESULT_PRUNE_DEFAULTS).toEqual({
      thresholdChars: 8192,
      headChars: 4096,
      tailChars: 1024,
    });
    expect(resolveToolResultPruneConfig()).toEqual(TOOL_RESULT_PRUNE_DEFAULTS);
  });

  it('覆盖值原样生效', () => {
    expect(resolveToolResultPruneConfig({ thresholdChars: 1000, headChars: 100, tailChars: 50 })).toEqual({
      thresholdChars: 1000,
      headChars: 100,
      tailChars: 50,
    });
  });

  it('未知配置键抛错（防拼写错误被静默忽略）', () => {
    expect(() => resolveToolResultPruneConfig({ foo: 1 } as never)).toThrow(/unknown key/);
  });

  it('thresholdChars 必须为正整数', () => {
    expect(() => resolveToolResultPruneConfig({ thresholdChars: 0 })).toThrow(/positive integer/);
    expect(() => resolveToolResultPruneConfig({ thresholdChars: 1.5 })).toThrow(/positive integer/);
  });

  it('headChars/tailChars 必须为非负整数', () => {
    expect(() => resolveToolResultPruneConfig({ headChars: -1 })).toThrow(/non-negative integer/);
    expect(() => resolveToolResultPruneConfig({ tailChars: 1.2 })).toThrow(/non-negative integer/);
  });

  it('头 + 标记 + 尾超阈值时抛错', () => {
    expect(() =>
      resolveToolResultPruneConfig({ thresholdChars: 100, headChars: 60, tailChars: 40 }),
    ).toThrow(/at most thresholdChars/);
  });
});

describe('toolResultDeterministicPruneCore code point 计量与裁剪', () => {
  it('codePointLength 按 Unicode code point 计数（emoji 代理对计 1）', () => {
    expect(codePointLength('abc')).toBe(3);
    expect(codePointLength('😀')).toBe(1);
    expect(codePointLength('a😀b')).toBe(3);
  });

  it('未超阈值返回 null（含恰好等于阈值）', () => {
    expect(pruneToolResultText('x'.repeat(8192))).toBeNull();
    expect(pruneToolResultText('x'.repeat(8191))).toBeNull();
  });

  it('超阈值保留头尾并插入固定中段标记，总长不超阈值', () => {
    const text = 'HEAD-' + 'x'.repeat(9000) + '-TAIL';
    const outcome = pruneToolResultText(text);
    expect(outcome).not.toBeNull();
    expect(outcome!.text.startsWith('HEAD-')).toBe(true);
    expect(outcome!.text.endsWith('-TAIL')).toBe(true);
    expect(outcome!.text).toContain(TOOL_RESULT_PRUNE_MARKER);
    expect(outcome!.charsBefore).toBe(9010);
    expect(outcome!.charsAfter).toBeLessThanOrEqual(8192);
    expect(outcome!.charsAfter).toBe(4096 + codePointLength(TOOL_RESULT_PRUNE_MARKER) + 1024);
  });

  it('幂等：裁剪后再次裁剪返回 null', () => {
    const first = pruneToolResultText('y'.repeat(20_000));
    expect(first).not.toBeNull();
    expect(pruneToolResultText(first!.text)).toBeNull();
    expect(hasToolResultPruneMarker(first!.text)).toBe(true);
  });

  it('按 code point 切片不劈开代理对：5000 emoji 仅 5000 字符不触发裁剪', () => {
    const text = '😀'.repeat(5000);
    expect(text.length).toBe(10_000);
    expect(pruneToolResultText(text)).toBeNull();
  });

  it('9000 emoji 触发裁剪且不产生孤立代理项', () => {
    const text = '😀'.repeat(9000);
    const outcome = pruneToolResultText(text);
    expect(outcome).not.toBeNull();
    // info 头 4096 个完整 emoji + 标记 + 尾 1024 个完整 emoji
    expect(Array.from(outcome!.text).slice(0, 4096).every((ch) => ch === '😀')).toBe(true);
    // info 逐 code point 校验无孤立 surrogate：Array.from 结果每个元素长度为 2（emoji）或标记字符
    const markerChars = new Set(Array.from(TOOL_RESULT_PRUNE_MARKER));
    for (const ch of Array.from(outcome!.text)) {
      if (markerChars.has(ch)) continue;
      expect(ch).toBe('😀');
    }
    expect(outcome!.charsAfter).toBe(4096 + codePointLength(TOOL_RESULT_PRUNE_MARKER) + 1024);
  });

  it('内容块路径保留非文本块顺序并只插入一次标记', () => {
    const blocks = [
      { type: 'text' as const, text: 'A'.repeat(3000) },
      { type: 'media' as const, mediaType: 'image/png', data: 'base64' },
      { type: 'text' as const, text: 'B'.repeat(6000) },
      { type: 'text' as const, text: 'C'.repeat(1000) },
    ];
    expect(measureToolResultTextChars(blocks)).toBe(10_000);
    const outcome = pruneToolResultContentBlocks(blocks);
    expect(outcome).not.toBeNull();
    expect(outcome!.blocks).toHaveLength(4);
    expect(outcome!.blocks[0]?.type).toBe('text');
    expect(outcome!.blocks[1]).toEqual(blocks[1]);
    const markerCount = outcome!.blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .reduce((acc, b) => acc + (b.text as string).split(TOOL_RESULT_PRUNE_MARKER).length - 1, 0);
    expect(markerCount).toBe(1);
    expect(outcome!.charsAfter).toBeLessThanOrEqual(8192);
  });

  it('非文本块计 0：仅图片块不触发裁剪', () => {
    const blocks = [
      { type: 'media', mediaType: 'image/png', data: 'z'.repeat(20_000) },
      { type: 'text', text: '短文本' },
    ];
    expect(measureToolResultTextChars(blocks)).toBe(3);
    expect(pruneToolResultContentBlocks(blocks)).toBeNull();
  });

  it('落盘预览形态：头部路径与尾部恢复指引均保留', () => {
    const persisted =
      '[Large tool result persisted]\n' +
      'Tool: run_command\n' +
      'Path: .yuna/tool-results/call-1.txt\n' +
      'Preview:\n' +
      'P'.repeat(20_000) +
      '\n(Full output saved to the path above — use read to retrieve it instead of re-running the tool.)';
    const outcome = pruneToolResultText(persisted);
    expect(outcome).not.toBeNull();
    expect(outcome!.text).toContain('Path: .yuna/tool-results/call-1.txt');
    expect(outcome!.text).toContain(
      '(Full output saved to the path above — use read to retrieve it instead of re-running the tool.)',
    );
    expect(outcome!.text).toContain(TOOL_RESULT_PRUNE_MARKER);
  });
});
