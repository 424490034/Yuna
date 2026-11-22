import React from 'react';
import { render, screen } from '@testing-library/react';
import { setCurrentLocale } from '../../../i18n';
import { SETTING_CARDS } from '../constants';
import { SettingsDialog } from '../components/SettingsDialog';

jest.mock('../../../../../apis/aria2/app', () => {
  const preferences = { system: {}, user: {} };
  const appInfo = {
    name: 'Yuna',
    version: '0.0.3',
    channel: 'latest',
    commit: null,
    license: 'MIT',
    links: {
      homepage: 'https://example.com/project',
      repository: 'https://example.com/project.git',
      issues: 'https://example.com/project/issues',
    },
    paths: {
      userDataPath: 'C:/data',
      settingsFolder: 'C:/data',
      systemConfigFile: 'C:/data/yuan-system.json',
      userConfigFile: 'C:/data/yuan-user.json',
      logFolder: 'C:/logs',
      logFile: 'C:/logs/main.log',
    },
  };
  return {
    useLoadPreferences: () => [{ data: preferences, loading: false }, jest.fn()],
    useSavePreference: () => [{}, jest.fn()],
    useSaveRestartPreference: () => [{}, jest.fn()],
    useGetAppInfo: () => [{ data: appInfo, loading: false }, jest.fn()],
    useOpenAppFolder: () => [{}, jest.fn()],
    useOpenExternalLink: () => [{}, jest.fn()],
  };
});

jest.mock('../../../../../apis/aria2/advanced', () => {
  const info = {
    rpcSecret: { configured: true, masked: '••••••••••••' },
    persistence: {
      enabled: true,
      historyLimit: -1,
      supported: true,
      dbPath: 'C:/data/aria2.db',
    },
    paths: {
      userDataPath: 'C:/data',
      settingsFolder: 'C:/data',
      systemConfigFile: 'C:/data/yuan-system.json',
      userConfigFile: 'C:/data/yuan-user.json',
      engineConfigFile: 'C:/engine/aria2.conf',
      logFolder: 'C:/logs',
      logFile: 'C:/logs/main.log',
    },
  };
  return {
    useGetAdvancedInfo: () => [{ data: info, loading: false }, jest.fn()],
    useRevealRpcSecret: () => [{}, jest.fn()],
    useResetRpcSecret: () => [{}, jest.fn()],
    useSaveEnginePersistence: () => [{}, jest.fn()],
  };
});

jest.mock('../../../../../apis/aria2/config', () => ({
  useChangeGlobalOptions: () => [{}, jest.fn()],
  useRestartEngine: () => [{}, jest.fn()],
  useGetVersion: () => [{ data: { version: '1.36.0' } }],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
  }),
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

/** 高级设置卡片 */
const advancedCard = SETTING_CARDS.find((card) => card.id === 'advanced');

/** 关于卡片 */
const aboutCard = SETTING_CARDS.find((card) => card.id === 'about');

describe('SettingsDialog advanced and about cards', () => {
  beforeEach(() => {
    setCurrentLocale('en');
  });

  afterEach(() => {
    setCurrentLocale('zh-CN');
  });

  it('高级卡片渲染密钥、持久化、路径与原有字段且不重复', async () => {
    render(<SettingsDialog card={advancedCard ?? null} onClose={jest.fn()} />);

    expect(await screen.findByText('RPC secret')).toBeInTheDocument();
    expect(screen.getByText('SQLite persistence')).toBeInTheDocument();
    expect(screen.getByText('Settings and configuration files')).toBeInTheDocument();
    expect(screen.getByText('RPC listen port')).toBeInTheDocument();
    expect(screen.getAllByText('RPC secret')).toHaveLength(1);
  });

  it('关于卡片展示版本、构建信息与资源链接', async () => {
    render(<SettingsDialog card={aboutCard ?? null} onClose={jest.fn()} />);

    expect(await screen.findByText('About this application')).toBeInTheDocument();
    expect(screen.getByText('0.0.3')).toBeInTheDocument();
    expect(screen.getByText('Aria2 1.36.0')).toBeInTheDocument();
    expect(screen.getByText('MIT')).toBeInTheDocument();
    expect(screen.getByText('Project links')).toBeInTheDocument();
    expect(screen.getByText('Not available')).toBeInTheDocument();
  });
});
