import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GeoIpPanel } from '../components/GeoIpPanel';

/** 设置域读取 mock */
const mockRefetchDomains = jest.fn().mockResolvedValue(undefined);
/** GeoIP 状态读取 mock */
const mockRefetchStatus = jest.fn().mockResolvedValue(undefined);
/** 保存设置 mock */
const mockSaveDomains = jest.fn().mockResolvedValue({ data: {} });
/** 更新数据库 mock */
const mockUpdateDatabase = jest.fn().mockResolvedValue({ data: {} });

jest.mock('../../../../../apis/aria2/settings', () => {
  const geoip = {
    enabled: true,
    source: 'ip-location-db',
    customUrl: '',
    autoUpdate: true,
    autoUpdateIntervalDays: 7,
    lastUpdatedAt: 1000,
    databaseVersion: 'v1',
    allowRemoteLookup: false,
  };
  const status = {
    enabled: true,
    hasDatabase: true,
    loaded: true,
    lastUpdatedAt: 1000,
    databaseVersion: 'v1',
    sizeBytes: 2048,
    entryCount: 10,
    isDownloading: false,
    fallbackActive: false,
    lastError: '',
    source: 'ip-location-db',
    allowRemoteLookup: false,
  };
  const domains = { version: 1, nat: {}, geoip };
  return {
    useGetSettingsDomains: () => [
      { data: domains, loading: false },
      mockRefetchDomains,
    ],
    useGetGeoIpStatus: () => [
      { data: status, loading: false },
      mockRefetchStatus,
    ],
    useSaveSettingsDomains: () => [{}, mockSaveDomains],
    useUpdateGeoIpDatabase: () => [{ loading: false }, mockUpdateDatabase],
  };
});

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
  }),
}));

describe('GeoIpPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('展示本地库状态与隐私提示', async () => {
    render(<GeoIpPanel />);
    expect(await screen.findByText('本地数据库')).toBeInTheDocument();
    expect(screen.getByText('已加载')).toBeInTheDocument();
    expect(
      screen.getByText(/隐私提示：节点位置默认只查本地库/),
    ).toBeInTheDocument();
  });

  it('点击立即更新会发起下载请求', async () => {
    render(<GeoIpPanel />);
    const updateButton = await screen.findByRole('button', {
      name: '立即更新',
    });
    fireEvent.click(updateButton);
    await waitFor(() => {
      expect(mockUpdateDatabase).toHaveBeenCalledTimes(1);
    });
  });

  it('修改公网回退开关后保存补丁', async () => {
    render(<GeoIpPanel />);
    const toggle = await screen.findByRole('switch', {
      name: '允许公网回退查询',
    });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(mockSaveDomains).toHaveBeenCalledWith({
        data: {
          patch: {
            geoip: expect.objectContaining({ allowRemoteLookup: true }),
          },
        },
      });
    });
  });
});
