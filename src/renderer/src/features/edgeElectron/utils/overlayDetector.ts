/**
 * DOM 浮层遮挡检测器
 *
 * 背景：原生 WebContentsView 永远绘制在窗口所有 DOM 之上（原生层级），
 * z-index 对其无效。任何悬浮在视图上方的 DOM 浮层（弹窗/菜单/下拉候选）
 * 都会被原生视图盖住。
 *
 * 解法：检测「存在浮层与视图容器相交」→ 通知宿主截图并隐藏原生视图，
 * 浮层关闭后恢复。检测算法分三步：
 * 1. 类名清单标记候选浮层（我们用 data-edge-overlay 属性，语义更明确）
 * 2. MutationObserver 监听结构/属性变化，浮层出现/消失/移动时发事件
 * 3. 几何相交 + elementFromPoint 命中测试（确认浮层真实绘制在最上层，
 *    排除透明点击捕获层与祖先包含关系的误判）
 */

// info 检测结果：相交浮层列表（宿主据此决定隐藏/恢复原生视图）
export interface OverlayHit {
  /** 浮层元素 */
  element: HTMLElement;
  /** 浮层类型标记（data-edge-overlay 值，如 permission-dialog / find-bar） */
  kind: string;
  /** 浮层页面坐标矩形 */
  rect: { x: number; y: number; width: number; height: number };
}

// info 容器页面坐标矩形
interface ContainerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// info 计算元素页面坐标
const getPagePosition = (element: HTMLElement): ContainerRect => {
  const rect = element.getBoundingClientRect();
  return {
    x: rect.x + window.scrollX,
    y: rect.y + window.scrollY,
    width: rect.width,
    height: rect.height,
  };
};

// info 两矩形相交时返回交集中心点（用于命中测试采样），否则 null
const getOverlapCenterPoint = (
  a: ContainerRect,
  b: ContainerRect,
): { x: number; y: number } | null => {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right > left && bottom > top) {
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  }
  return null;
};

// info 命中测试排除类名：透明命中层（全屏点击捕获层、窗口 8 向缩放热区，z-index 高但非真实浮层，
// info 只承接指针事件不遮挡画面；跳过后才能找到其下方真实绘制的浮层）
export const OVERLAY_HIT_EXCLUDE_CLASS = 'edge-overlay-hit-exclude';

const HIT_TEST_EXCLUDED_CLASSES = [
  OVERLAY_HIT_EXCLUDE_CLASS,
];

// info 元素是否命中测试排除（类名匹配）
const isExcludedFromHitTest = (element: Element): boolean => {
  return HIT_TEST_EXCLUDED_CLASSES.some((className) =>
    element.classList.contains(className),
  );
};

/** 遮挡采样点：容器边缘内缩多档 + 内部 3×3 网格（坐标均为视口坐标） */
const collectOverlayProbePoints = (rect: DOMRect): Array<[number, number]> => {
  const points: Array<[number, number]> = [];
  const { left, top, right, bottom, width, height } = rect;
  if (width < 1 || height < 1) {
    return points;
  }
  // info 边缘内缩档位：从侧边探入的弹层只需覆盖其中一档即可命中
  const edgeOffsets = [1, 16];
  const verticalFractions = [0.06, 0.28, 0.5, 0.72, 0.94];
  const horizontalFractions = [0.15, 0.5, 0.85];
  for (const offset of edgeOffsets) {
    const inset = Math.min(offset, Math.floor(width / 4), Math.floor(height / 4));
    if (inset <= 0) {
      continue;
    }
    for (const fraction of verticalFractions) {
      const y = top + height * fraction;
      points.push([left + inset, y], [right - inset, y]);
    }
    for (const fraction of horizontalFractions) {
      const x = left + width * fraction;
      points.push([x, top + inset], [x, bottom - inset]);
    }
  }
  // info 内部 3×3：兜底覆盖大半个页面的弹层
  for (const fx of [0.25, 0.5, 0.75]) {
    for (const fy of [0.25, 0.5, 0.75]) {
      points.push([left + width * fx, top + height * fy]);
    }
  }
  return points;
};

// info 遮挡消失去抖时长（ms）：退场动画/React 重渲染会瞬时移除再重建浮层节点，
// info 若立即通知恢复会触发"隐藏→恢复→再隐藏"的截图风暴与视觉抖动，
// info 恢复通知延迟确认（遮挡出现仍立即通知，保证浮层尽快可见）
const OBSCURED_FALSE_DEBOUNCE_MS = 50;

export class OverlayDetector {
  // info 目标容器（浏览器视图占位元素）
  private container: HTMLElement | null = null;
  // info 遮挡状态变化监听器
  private listeners = new Set<(obscured: boolean) => void>();
  // info 结构监听（浮层挂载/卸载）
  private structuralObserver: MutationObserver | null = null;
  // info 每个浮层元素的属性监听（移动/缩放/显隐）
  private elementObservers = new WeakMap<HTMLElement, MutationObserver>();
  // info 已知浮层元素集合（当前 DOM 中带 data-edge-overlay 的元素）
  private trackedOverlays = new Set<HTMLElement>();
  // info 容器几何变化监听
  private resizeObserver: ResizeObserver | null = null;
  // info scroll 监听（页面坐标随滚动变化）
  private lastScrollX = 0;
  private lastScrollY = 0;
  // info 已销毁标记
  private destroyed = false;
  // info 上次通知结果（去重，仅状态变化时通知）
  private lastObscured = false;
  // info 遮挡消失去抖定时器（挂起期间的恢复通知被延迟确认）
  private falseDebounceTimer: number | null = null;
  // info 最近一次遮挡判定细节（诊断用）
  private lastHits: OverlayHit[] = [];
  // info 判定调度标记：合并同一帧内的高频结构变化，避免流式输出反复触发命中测试
  private evaluateScheduled = false;

  /** 遮挡状态变化事件（obscured=true 浮层出现 / false 全部关闭） */
  readonly onDidChange = (listener: (obscured: boolean) => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** 绑定目标容器并开始监听（幂等：重复绑定同一容器无副作用） */
  attach(container: HTMLElement): void {
    if (this.destroyed || this.container === container) {
      return;
    }
    this.detach();
    this.container = container;
    this.startObservers();
    // info 绑定后立即做首次判定
    this.evaluate();
  }

  /** 解绑容器并停止监听 */
  detach(): void {
    this.stopObservers();
    // info 清理挂起的恢复确认（detach 后状态归零，防过期回调触发）
    if (this.falseDebounceTimer !== null) {
      window.clearTimeout(this.falseDebounceTimer);
      this.falseDebounceTimer = null;
    }
    this.container = null;
    this.trackedOverlays.clear();
    this.lastHits = [];
    this.lastObscured = false;
  }

  /** 销毁检测器（释放全部观察器） */
  destroy(): void {
    this.destroyed = true;
    this.detach();
    this.listeners.clear();
  }

  /** 当前是否被遮挡 */
  isObscured(): boolean {
    return this.lastObscured;
  }

  /** 启动全部观察器 */
  private startObservers(): void {
    const container = this.container;
    if (!container) {
      return;
    }
    // info 结构监听：浮层挂载/卸载触发重判定（subtree 监听 body，覆盖 portal 挂载）
    this.structuralObserver = new MutationObserver(() => this.scheduleEvaluate());
    this.structuralObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
    // info 容器几何监听：容器移动/缩放后与浮层的相对关系变化，需重判定
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleEvaluate());
      this.resizeObserver.observe(container);
    }
    // info 滚动监听：页面坐标变化影响相交计算（本项目布局固定，兜底）
    this.lastScrollX = window.scrollX;
    this.lastScrollY = window.scrollY;
    window.addEventListener('scroll', this.handleScroll, true);
  }

  /** 停止全部观察器 */
  private stopObservers(): void {
    this.structuralObserver?.disconnect();
    this.structuralObserver = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('scroll', this.handleScroll, true);
    // info 逐个断开浮层属性观察器
    for (const element of this.trackedOverlays) {
      this.elementObservers.get(element)?.disconnect();
    }
    this.elementObservers = new WeakMap();
  }

  // info 滚动事件处理（capture 捕获内部滚动容器）
  private handleScroll = (): void => {
    if (
      window.scrollX !== this.lastScrollX ||
      window.scrollY !== this.lastScrollY
    ) {
      this.lastScrollX = window.scrollX;
      this.lastScrollY = window.scrollY;
      this.scheduleEvaluate();
    }
  };

  /** 合并同一帧内的高频重判定请求（流式输出/滚动期间只做一次命中测试） */
  private scheduleEvaluate(): void {
    if (this.destroyed || this.evaluateScheduled) {
      return;
    }
    this.evaluateScheduled = true;
    const run = (): void => {
      this.evaluateScheduled = false;
      // info 已销毁或已解绑时丢弃过期回调
      if (!this.destroyed && this.container) {
        this.evaluate();
      }
    };
    // info 优先跟随渲染帧；无 rAF 环境（测试/旧内核）退回宏任务
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(run);
      return;
    }
    window.setTimeout(run, 0);
  }

  /** 核心：重新扫描浮层并判定是否与容器相交遮挡 */
  private evaluate(): void {
    if (this.destroyed || !this.container) {
      return;
    }
    // info 1. 扫描当前 DOM 中的标记浮层：
    // info    a) data-edge-overlay 自定义浮层（权限弹窗/设备选择/书签浮框/地址栏候选）
    // info    b) .ant-popover（antd Popover 弹层，书签栏右键/文件夹/溢出菜单；ant-popover-hidden 为关闭态）
    // info    c) .ant-dropdown（antd Dropdown 下拉，打开态无 hidden 类）
    const elements = document.querySelectorAll<HTMLElement>(
      [
        '[data-edge-overlay]',
        '.ant-popover:not(.ant-popover-hidden)',
        '.ant-dropdown:not(.ant-dropdown-hidden)',
      ].join(','),
    );
    // info 2. 同步增量维护属性观察器（新元素 observe，移除元素 disconnect）
    const seen = new Set<HTMLElement>();
    for (const element of elements) {
      seen.add(element);
      if (!this.elementObservers.has(element)) {
        const observer = new MutationObserver(() => this.scheduleEvaluate());
        observer.observe(element, {
          attributes: true,
          attributeFilter: ['style', 'class'],
        });
        this.elementObservers.set(element, observer);
      }
    }
    for (const tracked of this.trackedOverlays) {
      if (!seen.has(tracked) && !tracked.isConnected) {
        this.elementObservers.get(tracked)?.disconnect();
        this.elementObservers.delete(tracked);
      }
    }
    this.trackedOverlays = seen;

    // info 3. 几何相交 + 命中测试
    const containerRect = getPagePosition(this.container);
    const hits: OverlayHit[] = [];
    for (const element of elements) {
      // info 祖先包含关系排除：浮层是容器的祖先（模态 backdrop 包住浏览器）时不算遮挡
      if (element.contains(this.container)) {
        continue;
      }
      // info 自身包含排除：容器内部自绘浮层（错误页/欢迎页）不算外部遮挡
      if (this.container.contains(element)) {
        continue;
      }
      const rect = getPagePosition(element);
      const center = getOverlapCenterPoint(containerRect, rect);
      if (!center) {
        continue;
      }
      // info 命中测试：交集中心点真实绘制的是否为该浮层（排除透明捕获层误判）
      const clientX = center.x - window.scrollX;
      const clientY = center.y - window.scrollY;
      const topmost = this.getTopmostElementAt(clientX, clientY);
      if (topmost && element.contains(topmost)) {
        hits.push({
          element,
          kind: element.dataset.edgeOverlay ?? '',
          rect,
        });
      }
    }
    // info 3.5 兜底：按真实命中层级采样，任何绘制在占位区上方的外部 DOM 元素都算遮挡
    // info （AI 侧栏的历史会话/模型选择等自定义浮层没有 data-edge-overlay，不能只认类名清单）
    for (const hit of this.probeOverlayHits()) {
      if (!hits.some((item) => item.element === hit.element)) {
        hits.push(hit);
      }
    }
    this.lastHits = hits;

    // info 4. 状态变化才通知（避免重复触发截图/显隐抖动）
    this.notifyIfChanged(hits.length > 0);
  }

  /** 通知遮挡状态变化（true 立即 / false 去抖确认，防退场动画引发的抖动） */
  private notifyIfChanged(obscured: boolean): void {
    if (obscured) {
      // info 遮挡出现：取消挂起的恢复确认并立即通知（浮层尽快可见）
      if (this.falseDebounceTimer !== null) {
        window.clearTimeout(this.falseDebounceTimer);
        this.falseDebounceTimer = null;
      }
      if (this.lastObscured) {
        return;
      }
      this.lastObscured = true;
      this.emitChanged();
      return;
    }
    // info 遮挡消失：仅当上次通知为 true 时才需要恢复
    if (!this.lastObscured) {
      return;
    }
    // info 已有挂起的恢复确认（等待稳定），不重复起定时器
    if (this.falseDebounceTimer !== null) {
      return;
    }
    this.falseDebounceTimer = window.setTimeout(() => {
      this.falseDebounceTimer = null;
      // info 挂起期间可能已 detach/destroy 或重新出现遮挡，二次确认
      if (this.destroyed || !this.lastObscured) {
        return;
      }
      this.lastObscured = false;
      this.emitChanged();
    }, OBSCURED_FALSE_DEBOUNCE_MS);
  }

  /** 向全部监听器广播当前遮挡状态 */
  private emitChanged(): void {
    for (const listener of this.listeners) {
      listener(this.lastObscured);
    }
  }

  /** 真实命中采样：返回绘制在视图占位区之上的外部浮层集合（不依赖类名标记） */
  private probeOverlayHits(): OverlayHit[] {
    const container = this.container;
    if (!container) {
      return [];
    }
    const rect = container.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      return [];
    }
    const hits: OverlayHit[] = [];
    const seen = new Set<HTMLElement>();
    for (const [clientX, clientY] of collectOverlayProbePoints(rect)) {
      const element = this.findExternalOverlayAt(clientX, clientY);
      if (!element || seen.has(element)) {
        continue;
      }
      seen.add(element);
      const elementRect = element.getBoundingClientRect();
      hits.push({
        element,
        kind: element.dataset.edgeOverlay || 'hit-tested',
        rect: {
          x: elementRect.x + window.scrollX,
          y: elementRect.y + window.scrollY,
          width: elementRect.width,
          height: elementRect.height,
        },
      });
    }
    return hits;
  }

  /** 指定视口坐标处最上层的外部浮层元素；命中视图自身占位层时返回 null */
  private findExternalOverlayAt(clientX: number, clientY: number): HTMLElement | null {
    const container = this.container;
    if (!container) {
      return null;
    }
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      // info 透明捕获层不参与判定，继续向下寻找其下方真实浮层
      if (isExcludedFromHitTest(element)) {
        continue;
      }
      // info 命中容器自身/内部节点 = 该采样点仍是视图占位区，没有浮层
      if (container.contains(element)) {
        return null;
      }
      // info 容器宿主（WebView 外层壳）及其铺底层属于视图自身，不算外部遮挡
      const host = container.parentElement;
      if (host && host.contains(element)) {
        return null;
      }
      return element instanceof HTMLElement ? element : null;
    }
    return null;
  }

  /** 取消判定挂起的微任务（宿主 detach 时防过期回调） */
  private getTopmostElementAt(clientX: number, clientY: number): Element | null {
    // info 快路径：elementFromPoint 单次命中
    const hit = document.elementFromPoint(clientX, clientY);
    if (hit && !isExcludedFromHitTest(hit)) {
      return hit;
    }
    // info 慢路径：顶层的排除元素（透明捕获层）挡住了，遍历完整命中列表找第一个未排除的
    const stack = document.elementsFromPoint(clientX, clientY);
    return stack.find((el) => !isExcludedFromHitTest(el)) ?? null;
  }

  /** 诊断信息：最近一次判定的相交浮层列表 */
  getHits(): OverlayHit[] {
    return this.lastHits;
  }
}
