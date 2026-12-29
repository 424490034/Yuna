import { act, renderHook } from '@testing-library/react';
import {
  useGetIdeSettings,
  useSetIdeAutoUpdateSettings,
} from '../../../../../apis/autoUpdate';
import { useAutoUpdatePreferences } from '../hooks/useAutoUpdateSettings';

jest.mock('../../../../../apis/autoUpdate', () => ({
  useGetIdeSettings: jest.fn(),
  useSetIdeAutoUpdateSettings: jest.fn(),
}));

/** 设置读取响应形状 */
type SettingsGetResult = {
  data: {
    ok: boolean;
    settings?: {
      autoUpdate?: { enabled: boolean; allowDifferential: boolean };
    };
  };
};

describe('useAutoUpdatePreferences', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('读取旧设置晚于用户切换时不会覆盖新选择', async () => {
    let resolveGet: ((value: SettingsGetResult) => void) | undefined;
    let resolveSet: ((value: { data: { ok: boolean } }) => void) | undefined;
    const getPromise = new Promise<SettingsGetResult>((resolve) => {
      resolveGet = resolve;
    });
    const setPromise = new Promise<{ data: { ok: boolean } }>((resolve) => {
      resolveSet = resolve;
    });
    (useGetIdeSettings as jest.Mock).mockReturnValue([
      {},
      jest.fn(() => getPromise),
    ]);
    (useSetIdeAutoUpdateSettings as jest.Mock).mockReturnValue([
      {},
      jest.fn(() => setPromise),
    ]);

    const { result } = renderHook(() => useAutoUpdatePreferences());
    act(() => {
      result.current.onToggleEnabled();
    });
    expect(result.current.settings.enabled).toBe(true);
    expect(result.current.savingField).toBe('enabled');

    await act(async () => {
      resolveGet?.({
        data: {
          ok: true,
          settings: {
            autoUpdate: { enabled: false, allowDifferential: true },
          },
        },
      });
      await getPromise;
    });
    expect(result.current.settings.enabled).toBe(true);

    await act(async () => {
      resolveSet?.({ data: { ok: true } });
      await setPromise;
    });
    expect(result.current.settings.enabled).toBe(true);
    expect(result.current.savingField).toBeNull();
  });

  it('未保存过设置时开关默认关闭', async () => {
    const getPromise = Promise.resolve({
      data: {
        ok: true,
        settings: {},
      },
    });
    (useGetIdeSettings as jest.Mock).mockReturnValue([
      {},
      jest.fn(() => getPromise),
    ]);
    (useSetIdeAutoUpdateSettings as jest.Mock).mockReturnValue([{}, jest.fn()]);

    const { result } = renderHook(() => useAutoUpdatePreferences());
    await act(async () => {
      await getPromise;
    });

    expect(result.current.settings).toEqual({
      enabled: false,
      allowDifferential: true,
    });
  });

  it('无并发切换时应用已保存的偏好', async () => {
    const getPromise = Promise.resolve({
      data: {
        ok: true,
        settings: {
          autoUpdate: { enabled: false, allowDifferential: false },
        },
      },
    });
    (useGetIdeSettings as jest.Mock).mockReturnValue([
      {},
      jest.fn(() => getPromise),
    ]);
    (useSetIdeAutoUpdateSettings as jest.Mock).mockReturnValue([{}, jest.fn()]);

    const { result } = renderHook(() => useAutoUpdatePreferences());
    await act(async () => {
      await getPromise;
    });

    expect(result.current.settings).toEqual({
      enabled: false,
      allowDifferential: false,
    });
    expect(result.current.settingsError).toBe('');
  });
});
