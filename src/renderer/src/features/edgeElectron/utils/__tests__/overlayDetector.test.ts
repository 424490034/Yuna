import { OverlayDetector } from '../overlayDetector';

/** 给元素设置固定的视口矩形（jsdom 无布局能力） */
const installRect = (
  element: HTMLElement,
  left: number,
  top: number,
  width: number,
  height: number,
): void => {
  const rect = {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => rect,
  } as DOMRect;
  element.getBoundingClientRect = () => rect;
};

/** 等待 MutationObserver 与 rAF 调度回调落地 */
const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** 等待遮挡消失去抖窗口结束 */
const flushDebounce = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 80));
};

describe('OverlayDetector 命中采样兜底', () => {
  // info 当前各元素在视口命中栈中的顺序（自上而下）
  let hitStack: Element[] = [];
  // info 被测检测器
  let detector: OverlayDetector;
  // info 视图占位容器
  let container: HTMLDivElement;
  // info 视图外壳（容器宿主，含提示铺底层）
  let host: HTMLDivElement;
  // info 遮挡状态变化接收器
  let listener: jest.Mock<void, [boolean]>;

  beforeEach(() => {
    document.body.innerHTML = '';
    hitStack = [];
    listener = jest.fn();
    // info rAF 同步执行，保证断言前判定已落地
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        callback(0);
        return 1;
      });
    // info jsdom 不实现元素命中查询，测试内注入受控命中栈
    document.elementsFromPoint = jest.fn(() => hitStack) as unknown as typeof document.elementsFromPoint;
    document.elementFromPoint = jest.fn(() => hitStack[0] ?? null) as unknown as typeof document.elementFromPoint;
    // info 视图外壳 + 占位容器（与 EdgeWebView 的 DOM 结构一致）
    host = document.createElement('div');
    container = document.createElement('div');
    host.appendChild(container);
    document.body.appendChild(host);
    installRect(container, 0, 0, 800, 600);
    hitStack = [container, document.body];
    detector = new OverlayDetector();
    detector.onDidChange(listener);
    detector.attach(container);
  });

  afterEach(() => {
    detector.destroy();
    jest.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('无浮层时不判定遮挡', () => {
    expect(listener).not.toHaveBeenCalled();
    expect(detector.isObscured()).toBe(false);
  });

  it('没有 data-edge-overlay 标记的自定义浮层也会被命中采样识别', async () => {
    // info 新建一个没有标记的浮层元素，仅覆盖容器右侧一条边
    const overlay = document.createElement('div');
    overlay.className = 'ref-editor-chat-dropdown';
    installRect(overlay, 760, 100, 400, 300);
    document.body.appendChild(overlay);
    hitStack = [overlay, container, document.body];

    await flush();

    expect(listener).toHaveBeenLastCalledWith(true);
    expect(detector.isObscured()).toBe(true);
    expect(detector.getHits().some((hit) => hit.element === overlay)).toBe(true);
    const hit = detector.getHits().find((item) => item.element === overlay);
    expect(hit?.kind).toBe('hit-tested');

    // info 浮层移除后，经去抖窗口恢复原生视图
    overlay.remove();
    hitStack = [container, document.body];
    await flush();
    await flushDebounce();
    expect(listener).toHaveBeenLastCalledWith(false);
    expect(detector.isObscured()).toBe(false);
  });

  it('透明捕获层之下的自定义浮层仍会被识别', async () => {
    // info 捕获层（排除类名）压在最上面，真实浮层在其下一层
    const closeLayer = document.createElement('div');
    closeLayer.className = 'edge-overlay-hit-exclude';
    installRect(closeLayer, 0, 0, 800, 600);
    const overlay = document.createElement('div');
    overlay.className = 'custom-popover';
    installRect(overlay, 0, 0, 800, 600);
    document.body.append(closeLayer, overlay);
    hitStack = [closeLayer, overlay, container, document.body];

    await flush();

    expect(detector.isObscured()).toBe(true);
    expect(detector.getHits().some((hit) => hit.element === overlay)).toBe(true);
  });

  it('视图自身的铺底层不算外部遮挡', async () => {
    // info 视图外壳内的铺底快照层（与容器同宿主）不应触发遮挡
    const ownLayer = document.createElement('div');
    host.appendChild(ownLayer);
    installRect(ownLayer, 0, 0, 800, 600);
    hitStack = [ownLayer, container, document.body];

    await flush();

    expect(listener).not.toHaveBeenCalled();
    expect(detector.isObscured()).toBe(false);
  });

  it('只存在透明缩放热区等排除层时不判定遮挡', async () => {
    // info 窗口四周的透明缩放热区（fixed、高 z-index）压住占位区边缘，但不遮挡画面
    const handle = document.createElement('div');
    handle.className = 'left edge-overlay-hit-exclude';
    installRect(handle, 0, 0, 6, 600);
    document.body.appendChild(handle);
    hitStack = [handle, container, document.body];

    await flush();

    expect(listener).not.toHaveBeenCalled();
    expect(detector.isObscured()).toBe(false);
  });

  it('既有的 data-edge-overlay 标记浮层判定保持生效', async () => {
    // info 带标记的权限弹窗仍走原几何相交路径
    const overlay = document.createElement('div');
    overlay.dataset.edgeOverlay = 'permission-dialog';
    installRect(overlay, 100, 100, 200, 150);
    document.body.appendChild(overlay);
    hitStack = [overlay, container, document.body];

    await flush();

    expect(listener).toHaveBeenLastCalledWith(true);
    expect(
      detector.getHits().some((hit) => hit.kind === 'permission-dialog'),
    ).toBe(true);
  });
});
