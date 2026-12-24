/** 共享主题观察器：订阅合并、分类分发、去重与退订测试 */
import { subscribeColorSchemeChange, subscribeThemeSurfaceChange } from '../../../../../../agent-chat/src/utils/themeChangeBus';

/** 等待 MutationObserver 微任务与回调批次完成 */
const flushMutations = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** 清理根节点主题属性，避免测试间互相污染 */
function resetRootThemeAttributes(): void {
  const root = document.documentElement;
  root.removeAttribute('data-color-scheme');
  root.removeAttribute('data-ui-style');
  root.removeAttribute('class');
  root.removeAttribute('style');
}

describe('themeChangeBus', () => {
  /** 本用例登记的退订函数 */
  let unsubscribers: Array<() => void> = [];

  beforeEach(() => {
    resetRootThemeAttributes();
  });

  afterEach(() => {
    for (const unsubscribe of unsubscribers) {
      unsubscribe();
    }
    unsubscribers = [];
    jest.restoreAllMocks();
    resetRootThemeAttributes();
  });

  it('多个订阅合并到单个 MutationObserver', () => {
    const observeSpy = jest.spyOn(MutationObserver.prototype, 'observe');
    unsubscribers.push(subscribeColorSchemeChange(jest.fn()));
    unsubscribers.push(subscribeThemeSurfaceChange(jest.fn()));
    unsubscribers.push(subscribeColorSchemeChange(jest.fn()));

    expect(observeSpy).toHaveBeenCalledTimes(1);
  });

  it('只在配色真实变化时通知配色订阅者，同值写入不重复通知', async () => {
    const colorListener = jest.fn();
    const surfaceListener = jest.fn();
    unsubscribers.push(subscribeColorSchemeChange(colorListener));
    unsubscribers.push(subscribeThemeSurfaceChange(surfaceListener));

    document.documentElement.setAttribute('data-color-scheme', 'light');
    await flushMutations();
    expect(colorListener).toHaveBeenCalledTimes(1);
    expect(surfaceListener).toHaveBeenCalledTimes(1);

    document.documentElement.setAttribute('data-color-scheme', 'light');
    await flushMutations();
    expect(colorListener).toHaveBeenCalledTimes(1);
    expect(surfaceListener).toHaveBeenCalledTimes(1);
  });

  it('仅内联样式变化时通知外观订阅者而不通知配色订阅者', async () => {
    const colorListener = jest.fn();
    const surfaceListener = jest.fn();
    unsubscribers.push(subscribeColorSchemeChange(colorListener));
    unsubscribers.push(subscribeThemeSurfaceChange(surfaceListener));

    document.documentElement.style.setProperty('--void-bg-0', '#000000');
    await flushMutations();

    expect(colorListener).not.toHaveBeenCalled();
    expect(surfaceListener).toHaveBeenCalledTimes(1);
  });

  it('全部退订后断开共享观察器，再次订阅时重新建立', () => {
    const disconnectSpy = jest.spyOn(MutationObserver.prototype, 'disconnect');
    const unsubscribeColor = subscribeColorSchemeChange(jest.fn());
    const unsubscribeSurface = subscribeThemeSurfaceChange(jest.fn());

    unsubscribeColor();
    expect(disconnectSpy).not.toHaveBeenCalled();
    unsubscribeSurface();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);

    const observeSpy = jest.spyOn(MutationObserver.prototype, 'observe');
    unsubscribers.push(subscribeColorSchemeChange(jest.fn()));
    expect(observeSpy).toHaveBeenCalledTimes(1);
  });

  it('单个订阅者抛错不阻断其余订阅者与后续批次', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = jest.fn(() => {
      throw new Error('boom');
    });
    const healthy = jest.fn();
    unsubscribers.push(subscribeColorSchemeChange(broken));
    unsubscribers.push(subscribeColorSchemeChange(healthy));

    document.documentElement.setAttribute('data-color-scheme', 'light');
    await flushMutations();
    expect(broken).toHaveBeenCalledTimes(1);
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalled();

    // info 后续批次仍需正常分发
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    await flushMutations();
    expect(healthy).toHaveBeenCalledTimes(2);
  });
});
