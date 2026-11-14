import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NatSettingsPanel } from '../components/NatSettingsPanel';

/** 设置域读取 mock */
const mockRefetchDomains = jest.fn().mockResolvedValue(undefined);
/** 保存设置 mock */
const mockSaveDomains = jest.fn().mockResolvedValue({ data: {} });

jest.mock('../../../../../apis/aria2/settings', () => {
  const nat = {
    enabled: true,
    preferredProtocol: 'auto',
    mappingTtl: 1200,
    gateway: '',
    remapOnNetworkChange: true,
    stunServers: ['stun.example.com:3478'],
    natTypeDetectionEnabled: false,
    portReachabilityCheckEnabled: false,
    portCheckerEndpoints: [],
    autoDiagnostic: false,
    diagnosticIntervalSec: 3600,
  };
  const domains = { version: 1, nat, geoip: {} };
  return {
    useGetSettingsDomains: () => [
      { data: domains, loading: false },
      mockRefetchDomains,
    ],
    useSaveSettingsDomains: () => [{}, mockSaveDomains],
  };
});

jest.mock('../../../../../apis/aria2/nat', () => ({
  useGetNatCapabilities: () => [
    {
      data: {
        upnp: true,
        natpmp: true,
        pcp: false,
        stun: true,
        portReachability: true,
        gatewayOverride: true,
        mappingTtl: true,
        mappingTtlRange: { min: 1200, max: 7200 },
      },
      loading: false,
    },
  ],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
  }),
}));

describe('NatSettingsPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('展示协议能力并标记 PCP 不可用', async () => {
    render(<NatSettingsPanel />);
    expect(await screen.findByText('协议能力')).toBeInTheDocument();
    expect(screen.getByText('UPnP 可用')).toBeInTheDocument();
    expect(screen.getByText('NAT-PMP 可用')).toBeInTheDocument();
    expect(screen.getByText('PCP 不可用')).toBeInTheDocument();
  });

  it('切换端口映射开关后保存补丁', async () => {
    render(<NatSettingsPanel />);
    const toggle = await screen.findByRole('switch', {
      name: '启用端口映射',
    });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(mockSaveDomains).toHaveBeenCalledWith({
        data: {
          patch: {
            nat: expect.objectContaining({ enabled: false }),
          },
        },
      });
    });
  });
});
