import React from 'react';
import { render, screen } from '@testing-library/react';
import { setCurrentLocale } from '../../../i18n';
import { SETTING_CARDS } from '../constants';
import { SettingsDialog } from '../components/SettingsDialog';

/** 偏好读取 mock */
const mockRefetch = jest.fn().mockResolvedValue(undefined);
/** 偏好保存 mock */
const mockSavePreference = jest.fn().mockResolvedValue({ data: undefined });

jest.mock('../../../../../apis/aria2/app', () => {
  // 稳定的偏好数据，避免每次渲染生成新对象触发重复初始化
  const data = {
    system: {},
    user: {
      theme: 'auto',
      'reduce-motion': true,
      'byte-units': 'decimal',
      'accent-color': 'violet',
      locale: 'en',
    },
  };
  return {
    useLoadPreferences: () => [{ data, loading: false }, mockRefetch],
    useSavePreference: () => [{}, mockSavePreference],
    useSaveRestartPreference: () => [{}, jest.fn()],
  };
});

jest.mock('../../../../../apis/aria2/config', () => ({
  useChangeGlobalOptions: () => [{}, jest.fn()],
  useRestartEngine: () => [{}, jest.fn()],
  useGetVersion: () => [{ data: { version: '1.0.0' } }],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({ success: jest.fn(), error: jest.fn() }),
}));

jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
}));

jest.mock('../../../../../providers/windowWrapperConfig', () => ({
  useWindowWrapperConfigContext: () => ({ containerId: '' }),
}));

jest.mock('../../../providers/DownloadAppearancePreferences', () => ({
  useDownloadAppearancePreferences: () => ({ refresh: jest.fn() }),
}));

/** Appearance 卡片 */
const appearanceCard = SETTING_CARDS.find((card) => card.id === 'appearance');

describe('SettingsDialog appearance fields', () => {
  beforeEach(() => {
    setCurrentLocale('en');
  });

  afterEach(() => {
    setCurrentLocale('zh-CN');
  });

  it('渲染下载中心外观字段且不包含宿主应用设置', async () => {
    render(<SettingsDialog card={appearanceCard ?? null} onClose={jest.fn()} />);
    expect(await screen.findByText('Language')).toBeInTheDocument();
    expect(screen.getByText('Accent color')).toBeInTheDocument();
    expect(screen.getByText('Byte units')).toBeInTheDocument();
    expect(screen.getByText('Reduce motion')).toBeInTheDocument();
    expect(screen.getByText('Speed effect')).toBeInTheDocument();
    expect(screen.getByText('Date display')).toBeInTheDocument();
    expect(screen.queryByText('Hardware acceleration')).not.toBeInTheDocument();
    expect(screen.queryByText('Tray icon theme')).not.toBeInTheDocument();
    expect(screen.queryByText('Dock/taskbar progress')).not.toBeInTheDocument();
  });
});
