import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApplicationSettingsPage } from '../index';

/** 页面初始设置 */
const initialSettings = {
  openAtLogin: false,
  startMinimized: false,
  closeAction: 'quit',
  confirmBeforeExit: false,
  hardwareAcceleration: true,
  trayTheme: 'auto',
  traySpeedometer: false,
  showProgressBar: true,
};

jest.mock('../../../../../apis/appSettings', () => {
  const save = jest.fn(
    async (config: { data: { settings: typeof initialSettings } }) => ({
      data: {
        settings: config.data.settings,
        restartRequired: config.data.settings.hardwareAcceleration === false,
      },
    }),
  );
  const reload = jest.fn();
  const restart = jest.fn().mockResolvedValue({ data: { restarting: true } });
  return {
    useLoadAppSettings: () => [
      { data: { settings: initialSettings }, loading: false },
      reload,
    ],
    useSaveAppSettings: () => [{}, save],
    useRestartApp: () => [{}, restart],
    __mocks: { save, reload, restart },
  };
});

jest.mock('../../../../../hooks/useMessage', () => {
  const success = jest.fn();
  const error = jest.fn();
  return {
    useMessage: () => ({ success, error }),
    __mocks: { success, error },
  };
});

jest.mock('../../../../../providers/windowWrapperConfig', () => ({
  useWindowWrapperConfigContext: () => ({ containerId: '' }),
}));

/** 接口模拟句柄 */
const apiMocks = (
  jest.requireMock('../../../../../apis/appSettings') as {
    __mocks: { save: jest.Mock; reload: jest.Mock; restart: jest.Mock };
  }
).__mocks;

describe('ApplicationSettingsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('渲染宿主应用设置字段', () => {
    render(<ApplicationSettingsPage />);

    expect(screen.getByText('应用设置')).toBeInTheDocument();
    expect(screen.getByLabelText('开机自动启动')).toBeInTheDocument();
    expect(screen.getByLabelText('启动时最小化')).toBeInTheDocument();
    expect(screen.getByLabelText('关闭按钮行为')).toBeInTheDocument();
    expect(screen.getByLabelText('退出前确认')).toBeInTheDocument();
    expect(screen.getByLabelText('托盘图标主题')).toBeInTheDocument();
    expect(screen.getByLabelText('托盘速度指示')).toBeInTheDocument();
    expect(screen.getByLabelText('任务栏下载进度')).toBeInTheDocument();
    expect(screen.getByLabelText('硬件加速')).toBeInTheDocument();
  });

  it('修改开关后保存设置', async () => {
    render(<ApplicationSettingsPage />);

    fireEvent.click(screen.getByLabelText('开机自动启动'));
    const saveButton = screen.getByRole('button', { name: '保存设置' });
    await waitFor(() => expect(saveButton).toBeEnabled());
    fireEvent.click(saveButton);

    await waitFor(() => expect(apiMocks.save).toHaveBeenCalledTimes(1));
    expect(apiMocks.save.mock.calls[0]?.[0]).toEqual({
      data: { settings: { ...initialSettings, openAtLogin: true } },
    });
  });

  it('硬件加速变更后弹出重启确认', async () => {
    render(<ApplicationSettingsPage />);

    fireEvent.click(screen.getByLabelText('硬件加速'));
    const saveButton = screen.getByRole('button', { name: '保存设置' });
    await waitFor(() => expect(saveButton).toBeEnabled());
    fireEvent.click(saveButton);

    expect(await screen.findByText('需要重启应用')).toBeInTheDocument();
  });
});
