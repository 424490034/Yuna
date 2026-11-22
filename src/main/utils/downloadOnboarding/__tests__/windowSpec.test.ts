import {
  ONBOARDING_WINDOW_MAX_HEIGHT,
  ONBOARDING_WINDOW_MAX_WIDTH,
  ONBOARDING_WINDOW_MIN_HEIGHT,
  ONBOARDING_WINDOW_MIN_WIDTH,
  resolveOnboardingWindowSpec,
} from '../windowSpec';

describe('download onboarding window spec', () => {
  it('大屏幕下限制在最大尺寸内', () => {
    const spec = resolveOnboardingWindowSpec({
      workAreaWidth: 3840,
      workAreaHeight: 2160,
      dark: false,
    });
    expect(spec.width).toBe(ONBOARDING_WINDOW_MAX_WIDTH);
    expect(spec.height).toBe(ONBOARDING_WINDOW_MAX_HEIGHT);
    expect(spec.minWidth).toBe(ONBOARDING_WINDOW_MIN_WIDTH);
    expect(spec.minHeight).toBe(ONBOARDING_WINDOW_MIN_HEIGHT);
  });

  it('小屏幕下保持最小可用尺寸', () => {
    const spec = resolveOnboardingWindowSpec({
      workAreaWidth: 800,
      workAreaHeight: 600,
      dark: false,
    });
    expect(spec.width).toBeGreaterThanOrEqual(ONBOARDING_WINDOW_MIN_WIDTH);
    expect(spec.height).toBeGreaterThanOrEqual(ONBOARDING_WINDOW_MIN_HEIGHT);
  });

  it('按系统主题选择窗口背景，避免加载闪烁', () => {
    const light = resolveOnboardingWindowSpec({
      workAreaWidth: 1920,
      workAreaHeight: 1080,
      dark: false,
    });
    const dark = resolveOnboardingWindowSpec({
      workAreaWidth: 1920,
      workAreaHeight: 1080,
      dark: true,
    });
    expect(light.dark).toBe(false);
    expect(dark.dark).toBe(true);
    expect(light.backgroundColor).not.toBe(dark.backgroundColor);
  });

  it('异常屏幕尺寸回退到最大窗口尺寸', () => {
    const spec = resolveOnboardingWindowSpec({
      workAreaWidth: Number.NaN,
      workAreaHeight: Number.NaN,
      dark: true,
    });
    expect(spec.width).toBe(ONBOARDING_WINDOW_MAX_WIDTH);
    expect(spec.height).toBe(ONBOARDING_WINDOW_MAX_HEIGHT);
  });
});
