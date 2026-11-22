import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProxySettingsPanel } from '../components/ProxySettingsPanel';

/** 保存偏好 mock */
const mockSavePreference = jest.fn().mockResolvedValue({ data: undefined });
/** 刷新 mock */
const mockRefetch = jest.fn().mockResolvedValue(undefined);

const settings = {
  enabled: true,
  protocol: 'http',
  host: '127.0.0.1',
  port: 8080,
  user: '',
  password: '',
  bypass: ['localhost'],
  scopes: {
    download: true,
    updateApp: false,
    updateTrackers: true,
    plugins: false,
  },
};

jest.mock('../../../../../apis/aria2/proxy', () => ({
  redactProxyUrl: (value: string) => value,
  useGetAppliedProxy: () => [
    {
      data: {
        settings,
        active: settings,
        snapshot: {
          downloadProxy: 'http://127.0.0.1:8080',
          downloadNoProxy: 'localhost',
          updateAppProxy: null,
          updateTrackersProxy: 'http://127.0.0.1:8080',
          appliedAt: 0,
          generation: 1,
        },
        capabilities: {
          download: true,
          updateApp: true,
          updateTrackers: true,
          plugins: false,
          pluginsReason: '当前宿主未提供插件网络代理接入点',
          pac: false,
          pacReason: 'aria2 无法直接读取 PAC',
          socks5: true,
          socks5Reason: '桌面端通过本地 HTTP 桥接支持 SOCKS5',
        },
        bridge: { running: false, port: 0 },
        failure: null,
      },
      loading: false,
    },
    mockRefetch,
  ],
  useImportSystemProxy: () => [{ loading: false }, jest.fn()],
  useValidateProxy: () => [
    { loading: false },
    jest.fn().mockResolvedValue({ data: { ok: true, reason: '' } }),
  ],
}));

jest.mock('../../../../../apis/aria2/app', () => ({
  useSavePreference: () => [{}, mockSavePreference],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  }),
}));

describe('ProxySettingsPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('展示与 IDE 内部下载代理相互独立的说明', async () => {
    render(<ProxySettingsPanel />);
    expect(await screen.findByText(/仅作用于下载中心任务/)).toBeInTheDocument();
  });

  it('展示作用域与插件不可用原因', async () => {
    render(<ProxySettingsPanel />);
    expect(await screen.findByText('插件 不可用')).toBeInTheDocument();
    expect(
      screen.getByText('当前宿主未提供插件网络代理接入点'),
    ).toBeInTheDocument();
  });

  it('保存代理作用域与绕过列表', async () => {
    render(<ProxySettingsPanel />);
    const downloadScope = await screen.findByLabelText('下载引擎');
    fireEvent.click(downloadScope);
    fireEvent.click(screen.getByRole('button', { name: '保存代理设置' }));
    await waitFor(() => {
      expect(mockSavePreference).toHaveBeenCalledWith({
        data: {
          preferences: {
            user: {
              proxy: expect.objectContaining({
                scopes: expect.objectContaining({ download: false }),
              }),
            },
          },
        },
      });
    });
  });
});
