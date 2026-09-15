/**
 * DOM 浮层遮挡检测器（对齐 VS Code browserView overlayManager）
 *
 * 背景：原生 WebContentsView 永远绘制在窗口所有 DOM 之上（原生层级），
 * z-index 对其无效。任何悬浮在视图上方的 DOM 浮层（弹窗/菜单/下拉候选）
 * 都会被原生视图盖住。
 *
 * 解法：检测「存在浮层与视图容器相交」→ 通知宿主截图并隐藏原生视图，
 * 浮层关闭后恢复。检测算法对齐 VS Code overlayManager.ts：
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

// info 计算元素页面坐标（对齐 VS Code getDomNodePagePosition）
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

// info 命中测试排除类名：透明全屏点击捕获层（ z-index 高但非真实浮层，跳过后才能
// info 找到其下方真实绘制的浮层，对齐 VS Code HIT_TEST_EXCLUDED_CLASSES）
const HIT_TEST_EXCLUDED_CLASSES = [
  'edge-overlay-hit-exclude',
];

// info 元素是否命中测试排除（类名匹配）
const isExcludedFromHitTest = (element: Element): boolean => {
  return HIT_TEST_EXCLUDED_CLASSES.some((className) =>
    element.classList.contains(className),
  );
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
    this.structuralObserver = new MutationObserver(() => this.evaluate());
    this.structuralObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
    // info 容器几何监听：容器移动/缩放后与浮层的相对关系变化，需重判定
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.evaluate());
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
      this.evaluate();
    }
  };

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
        const observer = new MutationObserver(() => this.evaluate());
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

    // info 3. 几何相交 + 命中测试（对齐 VS Code getOverlappingOverlays）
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
