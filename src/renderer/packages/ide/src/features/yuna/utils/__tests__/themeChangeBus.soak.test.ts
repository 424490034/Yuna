/**
 * 主题变更事件订阅长时 soak：多轮订阅/解除后 MutationObserver 与监听收敛。
 */

import { describe, expect, it, jest } from '@jest/globals';
import {
  subscribeColorSchemeChange,
  subscribeThemeSurfaceChange,
} from '../../../../../../agent-chat/src/utils/themeChangeBus';
import { RenderSoakStageTracker, readSoakRounds } from './helpers/soakEnv';

/** 等待 MutationObserver 异步回调 */
const flushMutations = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** 重置根节点主题属性，避免跨断言残留 */
function resetRootThemeAttributes(): void {
  const root = document.documentElement;
  root.removeAttribute('data-color-scheme');
  root.removeAttribute('data-ui-style');
  root.removeAttribute('class');
  root.removeAttribute('style');
}

describe('themeChangeBus 长时 soak', () => {
  it('多轮订阅/解除后观察器与监听均收敛', async () => {
    const rounds = readSoakRounds(3);
    const tracker = new RenderSoakStageTracker('theme-bus');
    const observeSpy = jest.spyOn(MutationObserver.prototype, 'observe');
    const disconnectSpy = jest.spyOn(MutationObserver.prototype, 'disconnect');
    resetRootThemeAttributes();

    try {
      for (let index = 0; index < rounds; index += 1) {
        tracker.mark(`round-${index + 1}`);
        const colorListener = jest.fn();
        const surfaceListener = jest.fn();
        const offColor = subscribeColorSchemeChange(colorListener);
        const offSurface = subscribeThemeSurfaceChange(surfaceListener);

        // info 同一时刻只保留一个观察器，轮次不得叠加
        expect(observeSpy).toHaveBeenCalledTimes(index + 1);

        document.documentElement.setAttribute(
          'data-color-scheme',
          index % 2 === 0 ? 'light' : 'dark',
        );
        await flushMutations();
        expect(colorListener).toHaveBeenCalledTimes(1);
        expect(surfaceListener).toHaveBeenCalledTimes(1);

        offColor();
        offSurface();
        expect(disconnectSpy).toHaveBeenCalledTimes(index + 1);

        // info 解除后写入主题属性不得再触发旧监听
        const frozenColor = colorListener.mock.calls.length;
        const frozenSurface = surfaceListener.mock.calls.length;
        document.documentElement.setAttribute('data-color-scheme', 'post-unsubscribe');
        await flushMutations();
        expect(colorListener.mock.calls.length).toBe(frozenColor);
        expect(surfaceListener.mock.calls.length).toBe(frozenSurface);
      }

      tracker.mark('assert-observer');
      expect(observeSpy.mock.calls.length).toBe(disconnectSpy.mock.calls.length);
      expect(observeSpy).toHaveBeenCalledTimes(rounds);
    } catch (error) {
      throw tracker.wrap(error);
    } finally {
      resetRootThemeAttributes();
      jest.restoreAllMocks();
    }
  });
});
