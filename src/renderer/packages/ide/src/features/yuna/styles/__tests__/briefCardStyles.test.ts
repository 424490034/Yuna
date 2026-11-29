/**
 * briefCardStyles.test — 语音讨论 Brief 卡动效与排版美化样式守卫。
 *
 * 口径：
 * - Brief 卡样式段（ref-vb-*）必须存在于 index.css；
 * - 只允许 --void-* 主题令牌取色，禁止硬编码颜色（明暗主题一致）；
 * - 排版关键点：元信息胶囊弱化为 meta 行、分节去卡中卡（分隔线列表）、
 *   元数据键值 chip 化、动作区主次分明；
 * - 动效关键点：入场 fade+rise（prefers-reduced-motion 关停）、
 *   分节展开 grid-rows 过渡、hover 统一过渡时长。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** yuna 样式目录 */
const STYLE_DIR = 'src/renderer/packages/ide/src/features/yuna/styles';

/** index.css 全文 */
const INDEX_CSS = readFileSync(join(STYLE_DIR, 'index.css'), 'utf8');

/** 提取 Brief 卡样式段（自 Brief 卡模块标记起至下一个模块标记或文件尾） */
function readBriefBlock(): string {
  const start = INDEX_CSS.indexOf('/* ===== Brief 卡（主对话流语音讨论收敛产物） ===== */');
  if (start < 0) {
    return '';
  }
  // info 段尾：从段标记行之后找下一个「/* =====」模块标记（跳过标记行自身的结尾）
  const afterMarker = INDEX_CSS.indexOf('\n', start) + 1;
  const nextModule = INDEX_CSS.indexOf('/* =====', afterMarker);
  const end = nextModule > 0 ? nextModule : INDEX_CSS.length;
  return INDEX_CSS.slice(start, end);
}

describe('Brief 卡动效与排版美化样式守卫', () => {
  it('Brief 卡样式段存在且包含全部关键选择器', () => {
    const block = readBriefBlock();
    expect(block).not.toBe('');
    for (const selector of [
      '.ref-vb-card',
      '.ref-vb-card-topline',
      '.ref-vb-ended-pill',
      '.ref-vb-section',
      '.ref-vb-section-body',
      '.ref-vb-meta-row',
      '.ref-vb-action',
      '.ref-vb-action--primary',
    ]) {
      expect(block).toContain(selector);
    }
  });

  it('样式只用 --void-* 令牌取色，不硬编码颜色', () => {
    const block = readBriefBlock();
    expect(block).toContain('var(--void-');
    const colorDecls = block.match(/(?:^|\s)(?:color|background|background-color|border-color)\s*:[^;]+;/g) ?? [];
    const offenders = colorDecls.filter((decl) => {
      const stripped = decl.replace(/var\([^)]*\)/g, '').replace(/--[a-z0-9-]+/gi, '');
      return /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(stripped);
    });
    expect(offenders).toEqual([]);
  });

  it('分节列表去卡中卡：section 无可见边框无底色，用分隔线分组', () => {
    const block = readBriefBlock();
    const sectionRule = block.match(/\.ref-vb-section\s*\{[^}]*\}/)?.[0] ?? '';
    // info 只允许 none/transparent（显式去边框去底色），不允许描边或主题底色
    expect(sectionRule).toMatch(/border:\s*none/);
    expect(sectionRule).toMatch(/background:\s*transparent/);
    expect(block).toMatch(/\.ref-vb-section\s*\+\s*\.ref-vb-section[^{]*\{[^}]*border-top:\s*1px solid var\(--void-border-soft\)/);
  });

  it('入场动效：fade+rise 且 prefers-reduced-motion 关停', () => {
    const block = readBriefBlock();
    expect(block).toMatch(/@keyframes ref-vb-in/);
    expect(block).toMatch(/\.ref-vb-card\s*\{[^}]*animation:\s*ref-vb-in/);
    expect(block).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[^}]*\.ref-vb-card\s*\{[^}]*animation:\s*none/);
  });

  it('分节展开过渡：grid-template-rows 0fr→1fr 而非硬切', () => {
    const block = readBriefBlock();
    expect(block).toMatch(/\.ref-vb-section-body\s*\{[^}]*grid-template-rows:\s*0fr/);
    expect(block).toMatch(/\.ref-vb-section-body\.is-open\s*\{[^}]*grid-template-rows:\s*1fr/);
    expect(block).toMatch(/\.ref-vb-section-body\s*\{[^}]*transition:[^;]*grid-template-rows/);
  });

  it('交互反馈统一过渡时长（120-200ms out-expo）', () => {
    const block = readBriefBlock();
    // info 取每条规则的首个声明块（排除 reduced-motion 的 transition:none 覆盖块）
    const firstRule = (sel: string): string =>
      block.match(new RegExp(`(?:^|\\n)\\s*${sel}\\s*\\{[^}]*\\}`))?.[0] ?? '';
    for (const sel of [
      '\\.ref-vb-copy-btn',
      '\\.ref-vb-action',
      '\\.ref-vb-link',
      '\\.ref-vb-section-head',
    ]) {
      expect(firstRule(sel)).toMatch(/transition:[^;}]*var\(--void-ease-out-expo\)/);
    }
  });
});
