/**
 * writeGuardCore 测试 — 截断投影守卫、read-selector 守卫与 edit 结果预算
 */
import {
  clampEditResultText,
  EDIT_RESULT_MAX_CHARS,
  guardReadSelectorWrite,
  guardWriteProjection,
} from '../writeGuardCore';

describe('guardWriteProjection（K1 截断投影守卫）', () => {
  const truncatedEcho =
    'line1\nline2\n[showing lines 1-50 of 300; use offset=51 to continue]';
  const minifiedEcho =
    'content...\n[output truncated at 50000 chars (minified/overlong line); use grep to narrow]';

  it('截断标记结尾且短于现文件 → 阻断', () => {
    expect(guardWriteProjection(truncatedEcho, 10_000).blocked).toBe(true);
    expect(guardWriteProjection(minifiedEcho, 10_000).blocked).toBe(true);
  });

  it('新建文件（existingLength=0）→ 放行', () => {
    expect(guardWriteProjection(truncatedEcho, 0).blocked).toBe(false);
  });

  it('待写内容不短于现文件 → 放行（正常覆盖）', () => {
    expect(guardWriteProjection(truncatedEcho, 50).blocked).toBe(false);
  });

  it('无截断标记 → 放行（合法的短内容覆盖，如清空文件）', () => {
    expect(guardWriteProjection('new content', 10_000).blocked).toBe(false);
  });

  it('阻断 reason 含重取指引', () => {
    expect(guardWriteProjection(truncatedEcho, 10_000).reason).toContain('offset/limit');
  });
});

describe('guardWriteProjection 列宽截断投影', () => {
  const columnEcho = 'const longLine = "…";\n[Some lines truncated to 512 chars]';
  const combinedEcho = 'line1\n\n[Showing lines 1-3 of 900. … Some lines truncated to 512 chars]';

  it('列宽标记结尾时即使内容不短于现文件也拒绝', () => {
    // info 列宽截断行以 `…` 替代尾部，长度不能证明投影完整，必须无条件拒绝
    const result = guardWriteProjection(columnEcho, 10);
    expect(result.blocked).toBe(true);
    expect(result.reason).toContain('column-cap');
    expect(result.reason).toContain('Re-read');
  });

  it('组合通知中的列宽条款同样视为列宽投影', () => {
    expect(guardWriteProjection(combinedEcho, 5).blocked).toBe(true);
  });

  it('新建文件与普通内容仍放行', () => {
    expect(guardWriteProjection(columnEcho, 0).blocked).toBe(false);
    expect(guardWriteProjection('plain content', 10_000).blocked).toBe(false);
  });
});

describe('guardWriteProjection 读截断通知形态', () => {
  it.each([
    'x\n[Showing lines 1-40 of 900]',
    'x\n[Showing 40 of 900 lines]',
    'x\n[120 more lines in file. Use offset=41 to continue]',
    'x\n[Line 1 exceeds 4KiB limit. Hashline output requires full lines]',
  ])('识别并拒绝截断投影：%s', (content) => {
    expect(guardWriteProjection(content, 50_000).blocked).toBe(true);
  });

  it('非列宽截断通知在内容不短于现文件时放行', () => {
    expect(guardWriteProjection('x\n[Showing lines 1-40 of 900]', 10).blocked).toBe(false);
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
