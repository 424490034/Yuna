/**
 * uiHardeningStyles.test — P2-06 provider/archive/observability UI 硬化样式守卫。
 *
 * 口径：
 * - 归档检索、可观测性卡片、spotlight 的硬化样式必须追加在 index.css 尾部；
 * - 新增样式只允许使用 --void-* 主题令牌，禁止硬编码颜色，保证明暗主题一致；
 * - 明暗两套主题都必须定义硬化所需的背景/前景/边框令牌。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** yuna 样式目录 */
const STYLE_DIR = 'src/renderer/packages/ide/src/features/yuna/styles';

/** 读取样式表文本 */
function readStyle(file: string): string {
  return readFileSync(join(STYLE_DIR, file), 'utf8');
}

/** 硬化样式段起始标记 */
const HARDENING_MARKER = '/* info P2-06 UI 硬化：归档检索 / 可观测性 / spotlight */';

/** index.css 全文 */
const INDEX_CSS = readStyle('index.css');

/** 从硬化标记到文件末尾的样式段 */
function readHardeningBlock(): string {
  const at = INDEX_CSS.indexOf(HARDENING_MARKER);
  return at >= 0 ? INDEX_CSS.slice(at) : '';
}

describe('P2-06 UI 硬化样式守卫', () => {
  it('硬化样式段已追加到 index.css 且包含关键选择器', () => {
    const block = readHardeningBlock();
    expect(block).not.toBe('');
    for (const selector of [
      '.ref-archive-search-snippet-text',
      '.ref-settings-observability-row-head',
      '.ref-settings-observability-name',
      '.ref-settings-observability-table-scroll',
      '.ref-settings-usage-kpis--ledger',
      '.ref-settings-spotlight-path',
      '.ref-settings-spotlight-score',
    ]) {
      expect(block).toContain(selector);
    }
  });

  it('硬化样式段只用 --void-* 令牌取色，不硬编码颜色', () => {
    const block = readHardeningBlock();
    expect(block).toContain('var(--void-');
    const colorDecls = block.match(/(?:^|\s)(?:color|background|background-color|border-color)\s*:[^;]+;/g) ?? [];
    const offenders = colorDecls.filter((decl) => {
      const stripped = decl.replace(/var\([^)]*\)/g, '').replace(/--[a-z0-9-]+/gi, '');
      return /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(stripped);
    });
    expect(offenders).toEqual([]);
  });

  it('归档片段与可观测性名称具备长文本溢出保护', () => {
    const block = readHardeningBlock();
    expect(block).toMatch(/\.ref-archive-search-snippet-text[^{]*\{[^}]*overflow-wrap:\s*anywhere/);
    expect(block).toMatch(/\.ref-settings-observability-name[^{]*\{[^}]*text-overflow:\s*ellipsis/);
    expect(block).toMatch(/\.ref-settings-observability-table-scroll[^{]*\{[^}]*overflow-x:\s*auto/);
    expect(block).toMatch(/\.ref-settings-spotlight-path[^{]*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it('明暗两套主题都定义硬化所需的 --void-* 令牌', () => {
    const tokens = ['--void-bg-1', '--void-bg-2', '--void-fg-1', '--void-fg-2', '--void-fg-3', '--void-border-soft'];
    for (const file of ['theme-dark.css', 'theme-light.css']) {
      const css = readStyle(file);
      for (const token of tokens) {
        expect(css).toContain(`${token}:`);
      }
    }
  });
});
