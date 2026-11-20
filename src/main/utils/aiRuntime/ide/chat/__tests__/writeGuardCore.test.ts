/**
 * writeGuardCore 测试 — 截断投影守卫、read-selector 守卫与 edit 结果预算
 */
import {
  classifyReadProjectionEnd,
  clampEditResultText,
  EDIT_RESULT_MAX_CHARS,
  guardReadSelectorWrite,
  guardWriteProjection,
  isTruncatedReadProjection,
  readProjectionPayloadLength,
} from '../writeGuardCore';

describe('guardWriteProjection（K1 截断投影守卫）', () => {
  const truncatedEcho =
    'line1\nline2\n[showing lines 1-50 of 300; use offset=51 to continue]';
  const minifiedEcho =
    'content...\n[output truncated at 50000 chars (minified/overlong line); use grep to narrow]';

  it('截断标记结尾且可见载荷短于现文件 → 阻断', () => {
    expect(guardWriteProjection(truncatedEcho, 10_000).blocked).toBe(true);
    expect(guardWriteProjection(minifiedEcho, 10_000).blocked).toBe(true);
  });

  it('新建文件（existingLength=0）→ 放行', () => {
    expect(guardWriteProjection(truncatedEcho, 0).blocked).toBe(false);
  });

  it('无截断标记 → 放行（合法的短内容覆盖，如清空文件）', () => {
    expect(guardWriteProjection('new content', 10_000).blocked).toBe(false);
  });

  it('正常长文件覆盖（无标记）→ 放行', () => {
    const longFile = Array.from({ length: 500 }, (_, index) => `line-${index + 1}`).join('\n');
    expect(guardWriteProjection(longFile, 100).blocked).toBe(false);
  });

  it('阻断 reason 含重取指引', () => {
    const result = guardWriteProjection(truncatedEcho, 10_000);
    expect(result.blocked && result.reason).toContain('edit_file');
  });

  it('可见载荷不短于现文件 → 放行（源文件已变短）', () => {
    expect(guardWriteProjection(truncatedEcho, 5).blocked).toBe(false);
  });

  it('通知文本很长但可见载荷短于现文件 → 仍阻断', () => {
    const echo = `a\n${'x'.repeat(200)}\n[Showing lines 1-2 of 900. Use offset=3 to continue]`;
    expect(guardWriteProjection(echo, 500).blocked).toBe(true);
  });

  it('CRLF 投影按 LF 归一长度判断', () => {
    const echo = 'a\r\nb\r\n[Showing lines 1-2 of 9. Use offset=3 to continue]';
    expect(guardWriteProjection(echo, 3).blocked).toBe(false);
    expect(guardWriteProjection(echo, 4).blocked).toBe(true);
  });
});

describe('guardWriteProjection 读截断通知形态', () => {
  it.each([
    'x\n[Showing lines 1-40 of 900]',
    'x\n[Showing 40 of 900 lines]',
    'x\n[Showing last 50.0KB across lines 4-8 of 8; line 4 is partial]',
    'x\n[120 more lines in file. Use offset=41 to continue]',
    'x\n[More lines in file (1.2MB total; not scanned to EOF). Use :21 to continue]',
    'x\n[...30ln elided; re-read needed ranges, e.g. a.ts:5-16,40-80]',
    'x\n[Line 1 exceeds 4KiB limit. Hashline output requires full lines]',
    'x\n(First 10 of 900 lines; use offset and limit to paginate.)',
    'x\n[output truncated at 50000 chars of 90000; narrow the filter or add ?offset=/&limit=]',
    'x\n[Showing 1200 of 9000 chars. Call read_file again with offset=1200 for more.]',
    'x\n[showing lines 1-50 of 300; use offset=51 to continue]',
  ])('识别并拒绝截断投影：%s', (content) => {
    expect(isTruncatedReadProjection(content)).toBe(true);
    expect(guardWriteProjection(content, 50_000).blocked).toBe(true);
  });

  it('files 分页提示不属于内容投影', () => {
    expect(isTruncatedReadProjection('x\n[Showing files 1-20 of 60. Use skip=20 for the next page]')).toBe(
      false,
    );
  });

  it('标记不在最后非空行 → 视为完整（按末尾行判定）', () => {
    const content = '[Showing lines 1-2 of 9. Use offset=3 to continue]\nreal last line';
    expect(classifyReadProjectionEnd(content)).toBe('complete');
    expect(guardWriteProjection(content, 100_000).blocked).toBe(false);
  });

  it('标记后允许尾随空行', () => {
    expect(guardWriteProjection('x\n[Showing lines 1-40 of 900]\n\n  ', 50_000).blocked).toBe(true);
  });

  it('JSON/字符闸尾注（含 of 分页）可解析可见载荷', () => {
    expect(
      readProjectionPayloadLength('body\n\n[output truncated at 12 chars of 99; narrow the filter]'),
    ).toBe('body'.length);
  });
});

describe('guardWriteProjection 列宽裁切与结构摘要', () => {
  it('列宽裁切通知任意长度都阻断', () => {
    const columnCut = `${'a'.repeat(500)}\n[Some lines truncated to 768 chars. Use :raw to read full lines]`;
    expect(classifyReadProjectionEnd(columnCut)).toBe('column-cut');
    expect(guardWriteProjection(columnCut, 10).blocked).toBe(true);
  });

  it('分页通知拼接列宽裁切子句同样阻断', () => {
    const columnCut =
      'x\n[Showing lines 1-4 of 5. … Some lines truncated to 768 chars. Use :raw to read full lines]';
    expect(classifyReadProjectionEnd(columnCut)).toBe('column-cut');
    expect(guardWriteProjection(columnCut, 1).blocked).toBe(true);
  });

  it('结构摘要末尾（含折叠块）任意长度都阻断', () => {
    const outline =
      '     1|const a = 1;\n  … lines 2-40 elided (39 lines)\n[outline] 41 lines, 1 folded block (ts)';
    expect(classifyReadProjectionEnd(outline)).toBe('outline');
    expect(guardWriteProjection(outline, 1).blocked).toBe(true);
  });

  it('无折叠块的结构摘要视为完整投影', () => {
    const outline = '     1|const a = 1;\n[outline] 1 lines, 0 folded blocks (ts)';
    expect(classifyReadProjectionEnd(outline)).toBe('complete');
    expect(guardWriteProjection(outline, 1).blocked).toBe(false);
  });
});

describe('guardReadSelectorWrite（K8a read-selector 守卫）', () => {
  it('路径:行号 selector 且文件不存在 → 阻断', () => {
    expect(guardReadSelectorWrite('a.ts:1-2', false).blocked).toBe(true);
    expect(guardReadSelectorWrite('src/a.ts:10', false).blocked).toBe(true);
  });

  it('分号多路径列表且文件不存在 → 阻断', () => {
    expect(guardReadSelectorWrite('a.ts;b.ts', false).blocked).toBe(true);
  });

  it('字面文件已存在 → 放行', () => {
    expect(guardReadSelectorWrite('a.ts:1-2', true).blocked).toBe(false);
  });

  it('普通路径无 selector 特征 → 放行', () => {
    expect(guardReadSelectorWrite('src/new-file.ts', false).blocked).toBe(false);
  });
});

describe('clampEditResultText（K8b edit 结果预算）', () => {
  it('未超限原样返回', () => {
    expect(clampEditResultText('short')).toBe('short');
  });

  it('超限截断并附省略标注', () => {
    const clamped = clampEditResultText('x'.repeat(EDIT_RESULT_MAX_CHARS + 100));
    expect(clamped.length).toBeLessThan(EDIT_RESULT_MAX_CHARS + 120);
    expect(clamped).toContain('[edit result truncated');
  });
});
