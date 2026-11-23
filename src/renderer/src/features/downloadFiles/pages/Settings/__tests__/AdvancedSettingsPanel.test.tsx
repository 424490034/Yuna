import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setCurrentLocale } from '../../../i18n';
import { AdvancedSettingsPanel } from '../components/AdvancedSettingsPanel';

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
  const mocks = {
    refetch: jest.fn().mockResolvedValue({ data: info }),
    reveal: jest.fn().mockResolvedValue({
      data: { secret: '0123456789abcdef0123456789abcdef' },
    }),
    reset: jest.fn().mockResolvedValue({ data: { configured: true } }),
    save: jest.fn().mockResolvedValue({ data: { applied: true } }),
  };
  return {
    useGetAdvancedInfo: () => [{ data: info, loading: false }, mocks.refetch],
    useRevealRpcSecret: () => [{}, mocks.reveal],
    useResetRpcSecret: () => [{}, mocks.reset],
    useSaveEnginePersistence: () => [{}, mocks.save],
    __mocks: mocks,
  };
});

jest.mock('../../../../../apis/aria2/app', () => {
  const mocks = {
    openFolder: jest.fn().mockResolvedValue({
      data: { target: 'logs', path: 'C:/logs', opened: true },
    }),
  };
  return {
    useOpenAppFolder: () => [{}, mocks.openFolder],
    __mocks: mocks,
  };
});

jest.mock('../../../../../hooks/useMessage', () => {
  const mocks = {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
  };
  return { useMessage: () => mocks, __mocks: mocks };
});

jest.mock('../../../../../providers/windowWrapperConfig', () => ({
  useWindowWrapperConfigContext: () => ({ containerId: '' }),
}));

/** 高级设置 API mock */
const advancedMocks = (
  jest.requireMock('../../../../../apis/aria2/advanced') as {
    __mocks: {
      refetch: jest.Mock;
      reveal: jest.Mock;
      reset: jest.Mock;
      save: jest.Mock;
    };
  }
).__mocks;

/** 应用 API mock */
const appMocks = (
  jest.requireMock('../../../../../apis/aria2/app') as {
    __mocks: { openFolder: jest.Mock };
  }
).__mocks;

/** 消息 API mock */
const messageMocks = (
  jest.requireMock('../../../../../hooks/useMessage') as {
    __mocks: { success: jest.Mock; error: jest.Mock };
  }
).__mocks;

describe('AdvancedSettingsPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setCurrentLocale('en');
  });

  afterEach(() => {
    setCurrentLocale('zh-CN');
  });

  it('渲染密钥掩码、持久化设置和文件路径', () => {
    render(<AdvancedSettingsPanel />);

    expect(screen.getByText('RPC secret')).toBeInTheDocument();
    expect(screen.getByText('••••••••••••')).toBeInTheDocument();
    expect(screen.getByText('SQLite persistence')).toBeInTheDocument();
    expect(screen.getByText('C:/data/yuan-system.json')).toBeInTheDocument();
    expect(screen.getByText('C:/logs/main.log')).toBeInTheDocument();
    expect(screen.getByLabelText('SQLite persistence')).toBeChecked();
  });

  it('查看密钥时展示明文', async () => {
    render(<AdvancedSettingsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Reveal' }));

    expect(await screen.findByTestId('rpc-secret-value')).toHaveTextContent(
      '0123456789abcdef0123456789abcdef',
    );
    expect(advancedMocks.reveal).toHaveBeenCalledTimes(1);
  });

  it('重置密钥需要确认并刷新状态', async () => {
    render(<AdvancedSettingsPanel />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Regenerate secret' }),
    );
    const okButton = await screen.findByRole('button', { name: 'OK' });
    fireEvent.click(okButton);

    await waitFor(() => {
      expect(advancedMocks.reset).toHaveBeenCalledTimes(1);
    });
    expect(advancedMocks.refetch).toHaveBeenCalled();
    expect(messageMocks.success).toHaveBeenCalledWith(
      'RPC secret regenerated',
    );
  });

  it('保存历史保留上限前要求确认', async () => {
    render(<AdvancedSettingsPanel />);

    const historyInput = screen.getByRole('spinbutton');
    fireEvent.change(historyInput, { target: { value: '500' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Save persistence' }),
    );

    const okButton = await screen.findByRole('button', { name: 'OK' });
    fireEvent.click(okButton);

    await waitFor(() => {
      expect(advancedMocks.save).toHaveBeenCalledWith({
        data: { enabled: true, historyLimit: 500 },
      });
    });
    expect(advancedMocks.refetch).toHaveBeenCalled();
    expect(messageMocks.success).toHaveBeenCalledWith(
      'Persistence settings saved',
    );
  });

  it('非法历史保留上限阻止保存', () => {
    render(<AdvancedSettingsPanel />);

    fireEvent.change(screen.getByRole('spinbutton'), {
      target: { value: '1.5' },
    });

    expect(
      screen.getByText(
        'History retention must be an integer between -1 and 1,000,000.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Save persistence' }),
    ).toBeDisabled();
  });

  it('打开日志目录调用后端并反馈结果', async () => {
    render(<AdvancedSettingsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Open log folder' }));

    await waitFor(() => {
      expect(appMocks.openFolder).toHaveBeenCalledWith({
        data: { target: 'logs' },
      });
    });
    expect(messageMocks.success).toHaveBeenCalledWith('Folder opened');
  });
});
