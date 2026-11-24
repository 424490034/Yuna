// 面板清单单测：确保关键面板齐全、选择器有效且设置入口自洽
import { PANEL_SPECS } from '../ui-smoke/panel-checks';

// 必需覆盖的关键面板
const REQUIRED_PANEL_IDS = [
  'provider',
  'observability',
  'spotlight',
  'diagnostics',
  'search',
  'knowledge',
  'sessionTransfer',
  'terminal',
  'largePreview',
  'archive',
];

describe('ui-smoke-panels', () => {
  it('覆盖全部关键面板且标识唯一', () => {
    // 面板标识集合
    const ids = PANEL_SPECS.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...REQUIRED_PANEL_IDS].sort());
  });

  it('每个面板都有非空选择器', () => {
    for (const spec of PANEL_SPECS) {
      expect(spec.selectors.length).toBeGreaterThan(0);
      expect(spec.selectors.every((selector) => selector.trim().length > 0)).toBe(true);
    }
  });

  it('设置面板带导航，归档与编辑器面板走独立入口', () => {
    for (const spec of PANEL_SPECS) {
      if (spec.kind === 'settings') {
        expect(typeof spec.nav).toBe('string');
        expect((spec.nav ?? '').trim().length).toBeGreaterThan(0);
      } else {
        expect(spec.nav).toBeUndefined();
      }
    }
  });

  it('可观测性面板落在计划与用量 tab，spotlight 需展开运行时工具', () => {
    // 可观测性面板
    const observability = PANEL_SPECS.find((spec) => spec.id === 'observability');
    expect(observability?.tab).toBe('plan');
    // spotlight 面板
    const spotlight = PANEL_SPECS.find((spec) => spec.id === 'spotlight');
    expect(spotlight?.reveal).toBe('phase7RuntimeTools');
  });

  it('第九期关键面使用稳定测试标识或独立入口', () => {
    // 诊断面板
    const diagnostics = PANEL_SPECS.find((spec) => spec.id === 'diagnostics');
    expect(diagnostics?.kind).toBe('settings');
    expect(diagnostics?.selectors).toContain('[data-testid="settings-diagnostics-panel"]');
    // 搜索与知识面板
    expect(PANEL_SPECS.find((spec) => spec.id === 'search')?.selectors).toContain(
      '[data-testid="settings-search-panel"]',
    );
    expect(PANEL_SPECS.find((spec) => spec.id === 'knowledge')?.selectors).toContain(
      '[data-testid="settings-knowledge-panel"]',
    );
    // 会话历史面板
    expect(PANEL_SPECS.find((spec) => spec.id === 'sessionTransfer')?.selectors).toContain(
      '[data-testid="settings-session-transfer-panel"]',
    );
    // 终端面板
    const terminal = PANEL_SPECS.find((spec) => spec.id === 'terminal');
    expect(terminal?.kind).toBe('editor-bottom');
    expect(terminal?.viewId).toBe('workbench.panel.terminal');
    // 大文本预览
    const preview = PANEL_SPECS.find((spec) => spec.id === 'largePreview');
    expect(preview?.kind).toBe('editor-preview');
    expect(preview?.selectors).toContain('.ref-editor-md-preview-scroll');
  });
});
