/**
 * themeTokenConvergence.test — yuna 主题令牌收敛守卫（T1–T5）。
 *
 * 口径：
 * - 深浅主题的 success/warning 只保留唯一语义值，禁止重复定义互相覆盖；
 * - 设置开关、MCP/插件徽标、状态 toast、完成态勾选只允许使用 --void-* 令牌；
 * - 明暗两套主题均可解析，禁止在目标规则内硬编码色值。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** yuna 样式目录（相对仓库根） */
const STYLE_DIR = 'src/renderer/packages/ide/src/features/yuna/styles';

/** 读取样式表文本 */
function readStyle(file: string): string {
  return readFileSync(join(STYLE_DIR, file), 'utf8');
}

/** 转义选择器中的正则元字符 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 按选择器取出独占行首的单个规则块内容 */
function readRule(css: string, selector: string): string {
  const re = new RegExp(`(?:^|\\n)${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`);
  const match = re.exec(css);
  if (!match) {
    throw new Error(`未找到样式规则：${selector}`);
  }
  return match[1];
}

/** 判断规则块是否残留硬编码颜色（var 引用与回退值不计入） */
function hasHardcodedColor(block: string): boolean {
  const stripped = block.replace(/var\([^)]*\)/g, '');
  return /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(stripped);
}

/** index.css 全文 */
const INDEX_CSS = readStyle('index.css');

describe('yuna 主题令牌收敛（T1–T5）', () => {
  it('T1 深色/浅色主题中 success/warning 各只定义一次且取值语义正确', () => {
    /** 静态确认后的唯一语义值（与收敛前实际生效值一致） */
    const expected = [
      { file: 'theme-dark.css', success: '#4ade80', warning: '#facc15' },
      { file: 'theme-light.css', success: '#15803d', warning: '#a16207' },
    ];
    for (const item of expected) {
      const css = readStyle(item.file);
      expect(css.match(/--void-status-success:/g)?.length ?? 0).toBe(1);
      expect(css.match(/--void-status-warning:/g)?.length ?? 0).toBe(1);
      expect(css).toContain(`--void-status-success: ${item.success};`);
      expect(css).toContain(`--void-status-warning: ${item.warning};`);
    }
  });

  it('T2 设置开关轨道与滑块只使用主题令牌', () => {
    const track = readRule(INDEX_CSS, '.ref-settings-toggle.is-on');
    expect(track).toContain('var(--void-accent)');
    expect(hasHardcodedColor(track)).toBe(false);

    const knob = readRule(INDEX_CSS, '.ref-settings-toggle-knob');
    expect(knob).toContain('var(--void-bg-0)');
    expect(knob).not.toContain('#fff');
  });

  it('T3 MCP 删除动作与插件徽标颜色走状态令牌', () => {
    const mcpDelete = readRule(INDEX_CSS, '.ref-mcp-server-action--delete:hover');
    expect(mcpDelete).toContain('var(--void-status-danger)');
    expect(hasHardcodedColor(mcpDelete)).toBe(false);

    const successBadge = readRule(INDEX_CSS, '.ref-settings-plugins-badge--success');
    expect(successBadge).toContain('var(--void-status-success)');
    expect(hasHardcodedColor(successBadge)).toBe(false);

    const warnBadge = readRule(INDEX_CSS, '.ref-settings-plugins-badge--warn');
    expect(warnBadge).toContain('var(--void-status-warning)');
    expect(hasHardcodedColor(warnBadge)).toBe(false);
  });

  it('T4 toast 状态色走 status 令牌或 soft 变体', () => {
    const okToast = readRule(INDEX_CSS, '.ref-sub-agent-bg-toast.is-ok');
    expect(okToast).toContain('var(--void-status-success-soft)');
    expect(okToast).toContain('var(--void-status-success)');
    expect(hasHardcodedColor(okToast)).toBe(false);

    const errToast = readRule(INDEX_CSS, '.ref-sub-agent-bg-toast.is-err');
    expect(errToast).toContain('var(--void-status-danger)');
    expect(hasHardcodedColor(errToast)).toBe(false);

    const successToast = readRule(INDEX_CSS, '.ref-settings-plugins-toast--success');
    expect(successToast).toContain('var(--void-status-success)');
    expect(hasHardcodedColor(successToast)).toBe(false);

    const errorToast = readRule(INDEX_CSS, '.ref-settings-plugins-toast--error');
    expect(errorToast).toContain('var(--void-status-danger)');
    expect(hasHardcodedColor(errorToast)).toBe(false);
  });

  it('T5 完成态勾选统一用成功色，进行态用强调色，待办用弱前景', () => {
    const planDone = readRule(INDEX_CSS, '.ref-plan-todo.is-done .ref-plan-todo-check');
    expect(planDone).toContain('var(--void-status-success)');
    expect(hasHardcodedColor(planDone)).toBe(false);

    const planDonePanel = readRule(
      INDEX_CSS,
      '.ref-agent-todo-panel .ref-plan-todo.is-done .ref-plan-todo-check',
    );
    expect(planDonePanel).toContain('var(--void-status-success)');
    expect(hasHardcodedColor(planDonePanel)).toBe(false);

    const bottomDone = readRule(INDEX_CSS, '.ref-bottom-todo-item.is-done .ref-bottom-todo-check');
    expect(bottomDone).toContain('var(--void-status-success)');
    expect(hasHardcodedColor(bottomDone)).toBe(false);

    const planPending = readRule(INDEX_CSS, '.ref-plan-todo .ref-plan-todo-check');
    expect(planPending).toContain('var(--void-fg-3)');

    const planActive = readRule(INDEX_CSS, '.ref-plan-todo.is-active');
    expect(planActive).toContain('var(--void-accent');
  });
});
