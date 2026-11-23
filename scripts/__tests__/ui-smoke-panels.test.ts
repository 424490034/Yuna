// 面板清单单测：确保关键面板齐全、选择器有效且设置入口自洽
import { PANEL_SPECS } from '../ui-smoke/panel-checks';

// 必需覆盖的关键面板
const REQUIRED_PANEL_IDS = ['provider', 'observability', 'spotlight', 'archive'];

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

  it('设置面板带导航，归档面板走独立入口', () => {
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
});
