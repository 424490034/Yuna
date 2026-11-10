/**
 * antdTheme.test.ts - Yuna 色板到 antd 主题配置的映射测试
 */
import { buildAntdThemeConfig, type YunaAntdPalette } from '../antdTheme';

/** 测试用深色色板 */
const darkPalette: YunaAntdPalette = {
  scheme: 'dark',
  bg0: '#11171c',
  bg1: '#151c22',
  bg2: '#1e2831',
  bg3: '#293743',
  fg0: '#f3f7f8',
  fg1: '#ced7dc',
  fg2: '#94a3af',
  fg3: '#657582',
  accent: '#37d6d4',
  success: '#4ade80',
  warning: '#facc15',
  error: '#f87171',
  onAccent: '#0b1116',
  shadowCard: '0 20px 44px rgba(0, 0, 0, 0.26)',
  shadowSoft: 'inset 0 1px 0 rgba(243, 247, 248, 0.03)',
  fontFamily: 'Test UI Font',
  fontFamilyCode: 'Test Code Font',
};

describe('buildAntdThemeConfig', () => {
  it('核心 token 使用 Yuna 背景、文本与强调色', () => {
    const config = buildAntdThemeConfig(darkPalette);
    expect(config.algorithm).toBeDefined();
    expect(config.token).toMatchObject({
      colorPrimary: '#37d6d4',
      colorBgBase: '#11171c',
      colorBgLayout: '#11171c',
      colorBgContainer: '#151c22',
      colorBgElevated: '#1e2831',
      colorText: '#f3f7f8',
      colorTextSecondary: '#ced7dc',
      colorTextTertiary: '#94a3af',
      colorTextQuaternary: '#657582',
      colorTextLightSolid: '#0b1116',
      colorWhite: '#0b1116',
      boxShadow: '0 20px 44px rgba(0, 0, 0, 0.26)',
      boxShadowSecondary: '0 20px 44px rgba(0, 0, 0, 0.26)',
      boxShadowTertiary: 'inset 0 1px 0 rgba(243, 247, 248, 0.03)',
      fontFamily: 'Test UI Font',
      fontFamilyCode: 'Test Code Font',
    });
  });

  it('浮层与表单组件使用主题表面色和高亮浅底', () => {
    const config = buildAntdThemeConfig(darkPalette);
    expect(config.components?.Select).toMatchObject({
      selectorBg: '#151c22',
      optionActiveBg: '#1e2831',
      optionSelectedBg: 'rgba(55, 214, 212, 0.14)',
    });
    expect(config.components?.Modal).toMatchObject({
      contentBg: '#151c22',
      headerBg: '#151c22',
      footerBg: '#151c22',
    });
    expect(config.components?.Table).toMatchObject({
      headerBg: '#1e2831',
      rowHoverBg: '#1e2831',
      borderColor: 'rgba(206, 215, 220, 0.09)',
    });
  });

  it('工具提示沿用主题深色表面而不是主按钮前景色', () => {
    const config = buildAntdThemeConfig(darkPalette);
    expect(config.components?.Tooltip).toMatchObject({
      colorBgSpotlight: '#293743',
      colorTextLightSolid: '#f3f7f8',
    });
  });

  it('不覆盖 antd 尺寸与圆角体系', () => {
    const config = buildAntdThemeConfig(darkPalette);
    expect(config.token?.borderRadius).toBeUndefined();
    expect(config.token?.fontSize).toBeUndefined();
    expect(config.token?.controlHeight).toBeUndefined();
  });

  it('支持三位十六进制颜色并正确派生透明度', () => {
    const config = buildAntdThemeConfig({ ...darkPalette, fg1: '#abc' });
    expect(config.token?.colorBorderSecondary).toBe(
      'rgba(170, 187, 204, 0.09)',
    );
  });
});
