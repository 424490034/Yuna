import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import {
  DownloadAppearancePreferencesProvider,
  useDownloadAppearancePreferences,
} from '../DownloadAppearancePreferences';
import {
  APPEARANCE_MIGRATION_MARKER,
  LEGACY_APPEARANCE_STORAGE_KEY,
  LEGACY_LANGUAGE_STORAGE_KEY,
} from '../appearancePreferences';
import { getByteUnitMode } from '../../utils/byteUnits';
import { getDateDisplayMode } from '../../utils/dateDisplay';

/** 偏好读取 mock 返回值 */
const mockRefetch = jest.fn().mockResolvedValue(undefined);

/** 偏好保存 mock */
const mockSavePreference = jest.fn().mockResolvedValue({ data: undefined });

/** 可变的偏好数据 */
const mockPreferencesState: { user: Record<string, unknown> } = { user: {} };

jest.mock('../../../../apis/aria2/app', () => ({
  useLoadPreferences: () => [
    {
      data: { system: {}, user: mockPreferencesState.user },
      loading: false,
    },
    mockRefetch,
  ],
  useSavePreference: () => [{}, mockSavePreference],
}));

jest.mock('../../i18n', () => ({
  useI18n: () => ({ locale: 'en' }),
}));

/** 读取上下文的探针组件 */
const Probe = () => {
  const { preferences } = useDownloadAppearancePreferences();
  return (
    <div
      data-testid="probe"
      data-theme={preferences.resolvedTheme}
      data-speed-effect={String(preferences.speedEffect)}
    />
  );
};

/**
 * 设置系统深色偏好
 * @param dark 是否深色
 */
const mockSystemDark = (dark: boolean) => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query: string) => ({
      matches: dark && query.includes('prefers-color-scheme: dark'),
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
};

describe('DownloadAppearancePreferencesProvider', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPreferencesState.user = {};
    mockRefetch.mockClear();
    mockSavePreference.mockClear();
    mockSavePreference.mockResolvedValue({ data: undefined });
  });

  it('默认配置立即同步外观与格式化器', async () => {
    render(
      <DownloadAppearancePreferencesProvider>
        <Probe />
      </DownloadAppearancePreferencesProvider>,
    );

    expect(await screen.findByTestId('probe')).toHaveAttribute(
      'data-theme',
      'light',
    );
    expect(getByteUnitMode()).toBe('binary');
    expect(getDateDisplayMode()).toBe('absolute');
  });

  it('用户配置立即应用并与系统主题回退一致', async () => {
    mockSystemDark(true);
    mockPreferencesState.user = {
      theme: 'auto',
      'reduce-motion': true,
      'speed-effect': true,
      'byte-units': 'decimal',
      'date-display': 'relative',
      'accent-color': 'violet',
    };

    render(
      <DownloadAppearancePreferencesProvider>
        <Probe />
      </DownloadAppearancePreferencesProvider>,
    );

    expect(await screen.findByTestId('probe')).toHaveAttribute(
      'data-theme',
      'dark',
    );
    expect(getByteUnitMode()).toBe('decimal');
    expect(getDateDisplayMode()).toBe('relative');
  });

  it('首次加载迁移旧的本地外观键并写入标记', async () => {
    window.localStorage.setItem(
      LEGACY_APPEARANCE_STORAGE_KEY,
      JSON.stringify({ speedEffect: true, dateDisplay: 'relative' }),
    );
    window.localStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, 'en');
    mockPreferencesState.user = {
      locale: 'zh-CN',
      theme: 'auto',
      'reduce-motion': false,
      'speed-effect': false,
      'byte-units': 'binary',
      'date-display': 'absolute',
      'accent-color': 'blue',
    };

    render(
      <DownloadAppearancePreferencesProvider>
        <Probe />
      </DownloadAppearancePreferencesProvider>,
    );

    await waitFor(() => {
      expect(mockSavePreference).toHaveBeenCalledWith({
        data: {
          preferences: {
            user: {
              locale: 'en',
              'speed-effect': true,
              'date-display': 'relative',
            },
          },
        },
      });
    });
    await waitFor(() => {
      expect(
        window.localStorage.getItem(APPEARANCE_MIGRATION_MARKER),
      ).toBe('1');
    });
  });
});
