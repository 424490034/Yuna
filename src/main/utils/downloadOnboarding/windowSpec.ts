/** 引导窗口尺寸计算参数 */
export interface OnboardingWindowMetrics {
  /** 屏幕可用宽度 */
  workAreaWidth: number;
  /** 屏幕可用高度 */
  workAreaHeight: number;
  /** 是否使用深色主题 */
  dark: boolean;
}

/** 引导窗口创建参数 */
export interface OnboardingWindowSpec {
  /** 窗口宽度 */
  width: number;
  /** 窗口高度 */
  height: number;
  /** 最小宽度 */
  minWidth: number;
  /** 最小高度 */
  minHeight: number;
  /** 窗口背景色，避免加载前闪白或闪黑 */
  backgroundColor: string;
  /** 是否按系统主题渲染原生边框 */
  dark: boolean;
}

/** 引导窗口最小宽度 */
export const ONBOARDING_WINDOW_MIN_WIDTH = 520;

/** 引导窗口最小高度 */
export const ONBOARDING_WINDOW_MIN_HEIGHT = 600;

/** 引导窗口最大宽度 */
export const ONBOARDING_WINDOW_MAX_WIDTH = 760;

/** 引导窗口最大高度 */
export const ONBOARDING_WINDOW_MAX_HEIGHT = 860;

/** 屏幕边距，避免窗口贴边 */
const WINDOW_WORK_AREA_MARGIN = 80;

/** 窗口宽度占屏幕可用宽度的比例 */
const WINDOW_WIDTH_RATIO = 0.42;

/** 窗口高度占屏幕可用高度的比例 */
const WINDOW_HEIGHT_RATIO = 0.78;

/** 浅色窗口背景 */
const LIGHT_BACKGROUND = '#f5f6f8';

/** 深色窗口背景 */
const DARK_BACKGROUND = '#111214';

/**
 * 将数值限制在区间内
 * @param value 原始值
 * @param min 最小值
 * @param max 最大值
 * @returns 限制后的值
 */
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

/**
 * 计算引导窗口尺寸
 * @param metrics 屏幕与主题参数
 * @returns 窗口创建参数
 */
export const resolveOnboardingWindowSpec = (
  metrics: OnboardingWindowMetrics,
): OnboardingWindowSpec => {
  const workAreaWidth = Number.isFinite(metrics.workAreaWidth)
    ? metrics.workAreaWidth
    : ONBOARDING_WINDOW_MAX_WIDTH / WINDOW_WIDTH_RATIO;
  const workAreaHeight = Number.isFinite(metrics.workAreaHeight)
    ? metrics.workAreaHeight
    : ONBOARDING_WINDOW_MAX_HEIGHT / WINDOW_HEIGHT_RATIO;
  const availableWidth = Math.max(
    ONBOARDING_WINDOW_MIN_WIDTH,
    workAreaWidth - WINDOW_WORK_AREA_MARGIN,
  );
  const availableHeight = Math.max(
    ONBOARDING_WINDOW_MIN_HEIGHT,
    workAreaHeight - WINDOW_WORK_AREA_MARGIN,
  );
  return {
    width: clamp(
      workAreaWidth * WINDOW_WIDTH_RATIO,
      ONBOARDING_WINDOW_MIN_WIDTH,
      Math.min(ONBOARDING_WINDOW_MAX_WIDTH, availableWidth),
    ),
    height: clamp(
      workAreaHeight * WINDOW_HEIGHT_RATIO,
      ONBOARDING_WINDOW_MIN_HEIGHT,
      Math.min(ONBOARDING_WINDOW_MAX_HEIGHT, availableHeight),
    ),
    minWidth: ONBOARDING_WINDOW_MIN_WIDTH,
    minHeight: ONBOARDING_WINDOW_MIN_HEIGHT,
    backgroundColor: metrics.dark ? DARK_BACKGROUND : LIGHT_BACKGROUND,
    dark: metrics.dark,
  };
};
