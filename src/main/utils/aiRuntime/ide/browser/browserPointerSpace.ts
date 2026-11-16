// info 浏览器截图指针坐标空间：记录最近一张视口截图与页面视口的映射关系，
// info 让坐标类动作（click_at / mouse_move / drag）把图像坐标还原为页面视口 CSS 坐标
// info 截图通常直接按 CSS 像素输出，此时图像坐标即视口坐标，无需换算；
// info 只有超限缩放后的截图才需要按帧反算，模型传图像上读到的位置即可

/** 模型可见截图长边上限（超过则按比例缩小，避免传输层二次缩放导致坐标失真） */
export const BROWSER_SCREENSHOT_MAX_EDGE = 2000;

/** 宽高（像素） */
export interface BrowserImageSize {
  /** 宽 */
  width: number;
  /** 高 */
  height: number;
}

/** 视口在截图图像上的位置（图像像素） */
export interface BrowserPointerFrame {
  /** 截图时视口的 CSS 尺寸 */
  viewport: BrowserImageSize;
  /** 视口左边界在图像上的位置（图像像素，未留白时为 0） */
  left: number;
  /** 视口上边界在图像上的位置（图像像素，未留白时为 0） */
  top: number;
  /** 视口在图像上的宽度（图像像素） */
  width: number;
  /** 视口在图像上的高度（图像像素） */
  height: number;
}

/** 坐标类动作传入的一个点 */
export interface BrowserPointerPoint {
  /** 横坐标 */
  x: number;
  /** 纵坐标 */
  y: number;
  /** x/y 为页面实测的视口 CSS 像素（而不是缩放截图上读到的位置） */
  css?: boolean;
}

/** 单页的指针坐标空间：CSS 像素，或最近一张缩放视口截图的帧 */
export class BrowserPointerSpace {
  /** 最近一张视口截图的帧 */
  #frame: BrowserPointerFrame | undefined;

  /** 工具最近一次调整后的视口尺寸（未调整时由帧自身尺寸代表最新已知值） */
  #resized: BrowserImageSize | undefined;

  /** 从下一张视口截图开始按帧读取坐标；传 undefined 表示截图本身就是 CSS 像素 */
  use(frame: BrowserPointerFrame | undefined): void {
    this.#frame = frame;
    this.#resized = undefined;
  }

  /** 工具已把视口调整为指定尺寸：旧截图上的坐标不再有效 */
  resized(viewport: BrowserImageSize): void {
    this.#resized = viewport;
  }

  /** 最近一张视口截图的帧（无帧表示图像像素即 CSS 像素） */
  get frame(): BrowserPointerFrame | undefined {
    return this.#frame;
  }

  /**
   * 把动作传入的点换算为页面视口 CSS 坐标
   * @param point 动作点（可声明 css=true 跳过换算）
   * @param viewport 当前视口尺寸；缺省取最近一次 resized 的值
   * @throws 当前视口与截图帧尺寸不一致时抛错（截图上的坐标已不存在于页面）
   */
  toViewport(
    point: BrowserPointerPoint,
    viewport: BrowserImageSize | undefined = this.#resized,
  ): { x: number; y: number } {
    const frame = this.#frame;
    if (!frame || point.css) {
      return { x: point.x, y: point.y };
    }
    if (
      viewport &&
      (Math.abs(viewport.width - frame.viewport.width) > 1 ||
        Math.abs(viewport.height - frame.viewport.height) > 1)
    ) {
      throw new Error(
        `The viewport is ${viewport.width}x${viewport.height} now, and the last screenshot shows it at ` +
          `${frame.viewport.width}x${frame.viewport.height}: pointer positions are read on that image. ` +
          'Take a new screenshot, or pass {css: true} to give viewport CSS pixels.',
      );
    }
    return {
      x: ((point.x - frame.left) * frame.viewport.width) / frame.width,
      y: ((point.y - frame.top) * frame.viewport.height) / frame.height,
    };
  }
}

/** 按页面对象登记指针空间（页面关闭后随 WeakMap 回收） */
const spaces = new WeakMap<object, BrowserPointerSpace>();

/** 读取页面绑定的指针空间（首次访问自动创建） */
export function getBrowserPointerSpace(target: object): BrowserPointerSpace {
  const existing = spaces.get(target);
  if (existing) {
    return existing;
  }
  const created = new BrowserPointerSpace();
  spaces.set(target, created);
  return created;
}

/** 清除页面绑定的指针空间（页面替换/连接重建时调用） */
export function resetBrowserPointerSpace(target: object): void {
  spaces.delete(target);
}

/** 指针帧推导入参 */
export interface BrowserPointerFrameInput {
  /** 截图覆盖区域：仅有视口截图会被坐标动作使用 */
  area: 'viewport' | 'page' | 'element';
  /** 截取时的 CSS 原始宽（无法解码时为 null） */
  originalWidth: number | null;
  /** 截取时的 CSS 原始高（无法解码时为 null） */
  originalHeight: number | null;
  /** 模型可见图像宽 */
  width: number;
  /** 模型可见图像高 */
  height: number;
}

/**
 * 推导视口截图帧：图像尺寸与 CSS 视口一致时返回 undefined（坐标无需换算）
 * @param input 区域、原始 CSS 尺寸与模型可见尺寸
 */
export function buildBrowserPointerFrame(
  input: BrowserPointerFrameInput,
): BrowserPointerFrame | undefined {
  if (input.area !== 'viewport') {
    return undefined;
  }
  const { originalWidth, originalHeight, width, height } = input;
  if (!originalWidth || !originalHeight || !width || !height) {
    return undefined;
  }
  // info 允许 1px 的取整误差：设备尺寸四舍五入不应被当成发生了缩放
  if (Math.abs(width - originalWidth) <= 1 && Math.abs(height - originalHeight) <= 1) {
    return undefined;
  }
  return {
    viewport: { width: Math.round(originalWidth), height: Math.round(originalHeight) },
    left: 0,
    top: 0,
    width,
    height,
  };
}

/** 坐标注记入参 */
export interface BrowserCoordinateNoteInput {
  /** 截图覆盖区域 */
  area: 'viewport' | 'page' | 'element';
  /** 图像尺寸无法解码（缩放标注不可信） */
  decodeFailed: boolean;
  /** 原始 CSS 宽 */
  originalWidth: number | null;
  /** 原始 CSS 高 */
  originalHeight: number | null;
  /** 模型可见图像宽 */
  width: number;
  /** 模型可见图像高 */
  height: number;
  /** 视口截图帧（undefined 表示图像即 CSS 像素） */
  frame: BrowserPointerFrame | undefined;
}

/** 解码失败注记 */
const DECODE_FAILED_NOTE =
  'The image decoder failed, so this is the original image.';

/** 无法确认缩放比例的注记 */
const UNKNOWN_SCALE_NOTE =
  "The screenshot's scale to CSS pixels could not be read; target elements by selector or id rather than pointer coordinates.";

/** 区域坐标目标说明 */
const AREA_TARGET = {
  page: "CSS pixels from the page's top-left corner (click_at takes viewport positions)",
  element: "CSS pixels from the element's top-left corner",
} as const;

/**
 * 生成截图坐标注记：仅在图像像素不是 CSS 像素时说明如何映射
 * @returns 注记文本；图像即 CSS 像素时返回 undefined
 */
export function describeBrowserScreenshotCoordinates(
  input: BrowserCoordinateNoteInput,
): string | undefined {
  if (input.decodeFailed || !input.originalWidth || !input.width) {
    return input.decodeFailed ? `${DECODE_FAILED_NOTE} ${UNKNOWN_SCALE_NOTE}` : UNKNOWN_SCALE_NOTE;
  }
  if (input.area === 'viewport') {
    const frame = input.frame;
    if (!frame) {
      return undefined;
    }
    // info 不给缩放系数：四舍五入的系数会被模型自行相乘，落点偏差数像素
    return (
      `This image is the ${frame.viewport.width}x${frame.viewport.height} viewport rescaled: ` +
      'click_at, mouse_move and drag points are positions on this image. ' +
      'Pass {css: true} with a position measured on the page (box, evaluate) instead of rescaling it.'
    );
  }
  const factor = (input.originalWidth / input.width).toFixed(2);
  if (factor === '1.00') {
    return undefined;
  }
  return `Multiply image coordinates by ${factor} to get ${AREA_TARGET[input.area]}.`;
}
