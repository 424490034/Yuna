/**
 * yunaUiAppearanceBroadcast.test — ui 外观域广播裁剪纯核心测试
 * 覆盖：外观补丁裁剪 / 混合补丁剥离布局键 / 纯布局补丁返回 null
 */
import { pickYunaUiAppearance, UI_APPEARANCE_KEYS } from '../yunaUiAppearanceBroadcast';

describe('pickYunaUiAppearance', () => {
  it('keeps appearance-only patches intact', () => {
    const ui = { colorMode: 'dark', themePresetId: 'cursor', accentColor: '#0169CC' };
    expect(pickYunaUiAppearance(ui)).toEqual(ui);
  });

  it('strips layout keys from mixed ui patches', () => {
    const ui = { colorMode: 'light', layoutMode: 'agent', sidebarLayout: { left: 200 } };
    expect(pickYunaUiAppearance(ui)).toEqual({ colorMode: 'light' });
  });

  it('returns null for layout-only patches (no broadcast needed)', () => {
    expect(pickYunaUiAppearance({ sidebarLayout: { left: 200, right: 300 } })).toBeNull();
    expect(pickYunaUiAppearance({ layoutMode: 'editor' })).toBeNull();
  });

  it('returns null for empty patches and covers the whitelist keys', () => {
    expect(pickYunaUiAppearance({})).toBeNull();
    expect(UI_APPEARANCE_KEYS.length).toBeGreaterThan(0);
  });
});
