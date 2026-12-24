// info useSttSettings 广播补丁应用单测：stt 补丁本地合并不重取，旧版载荷回退全量 get
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSttSettings } from '../../../../../../agent-chat/src/hooks/useSttSettings';
import type { SettingsChangePayload } from '../../../../../../agent-chat/src/hooks/settingsChangePatch';

describe('useSttSettings', () => {
  /** 设置变更监听器（订阅回调） */
  let listener: ((payload: SettingsChangePayload) => void) | undefined;
  /** settings:get 调用计数 */
  let getCount = 0;

  beforeEach(() => {
    listener = undefined;
    getCount = 0;
    const shell = {
      invoke: (channel: string) => {
        if (channel === 'settings:get') {
          getCount += 1;
          return Promise.resolve({ stt: { enabled: true, language: 'zh', submitTrigger: 'enter' } });
        }
        return Promise.resolve({ ok: true });
      },
      subscribeSettingsChanged: (callback: (payload: SettingsChangePayload) => void) => {
        listener = callback;
        return () => {
          listener = undefined;
        };
      },
    };
    Object.defineProperty(window, 'yunaShell', { value: shell, configurable: true });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'yunaShell');
  });

  it('首次全量读取后，stt 补丁广播本地合并且不再调用 settings:get', async () => {
    const { result } = renderHook(() => useSttSettings());
    await waitFor(() => expect(result.current.enabled).toBe(true));
    expect(getCount).toBe(1);

    act(() => {
      listener?.({
        domains: ['stt'],
        version: 2,
        patch: { stt: { enabled: false, language: 'en', submitTrigger: 'never' } },
      });
    });
    await waitFor(() => expect(result.current.enabled).toBe(false));
    expect(result.current.language).toBe('en');
    expect(result.current.submitTrigger).toBe('never');
    expect(getCount).toBe(1);
  });

  it('无关域补丁跳过，旧版无补丁载荷回退全量 get', async () => {
    const { result } = renderHook(() => useSttSettings());
    await waitFor(() => expect(result.current.enabled).toBe(true));

    act(() => {
      listener?.({ domains: ['models'], version: 2, patch: { models: {} } });
    });
    expect(getCount).toBe(1);

    act(() => {
      listener?.({ path: 'stt' });
    });
    await waitFor(() => expect(getCount).toBe(2));
  });
});
