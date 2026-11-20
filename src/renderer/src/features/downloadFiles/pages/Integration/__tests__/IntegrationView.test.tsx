import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntegrationView } from '../components/IntegrationView';
import type { IntegrationViewProps } from '../types';
import type {
  PairStatusResult,
  TrustedClientInfo,
} from '../../../../../../../main/utils/downloadBridge/types';
import type { DesktopIntegrationStatus } from '../../../../../../../main/utils/downloadBridge/desktopIntegration/types';

/** 客户端样例 */
const CLIENT: TrustedClientInfo = {
  id: 'client-1',
  browser: 'chromium',
  extensionId: 'a'.repeat(32),
  installationId: 'install-0001',
  origin: `chrome-extension://${'a'.repeat(32)}`,
  createdAt: 1_700_000_000_000,
  lastSeenAt: 1_700_000_100_000,
  connected: true,
};

/** 创建视图属性 */
const createProps = (
  overrides: Partial<IntegrationViewProps> = {},
): IntegrationViewProps => ({
  health: {
    running: true,
    port: 17832,
    address: 'http://127.0.0.1:17832',
    wsUrl: 'ws://127.0.0.1:17832/ws',
    protocolVersion: 1,
    clientCount: 1,
    connectedCount: 1,
  },
  clients: [CLIENT],
  loading: false,
  pairLoading: false,
  pairActionLoading: false,
  revokeLoading: false,
  pair: null,
  revokeTarget: null,
  message: null,
  messageError: false,
  onRefresh: jest.fn(),
  onStartPair: jest.fn(),
  onApprove: jest.fn(),
  onDeny: jest.fn(),
  onRequestRevoke: jest.fn(),
  onCancelRevoke: jest.fn(),
  onConfirmRevoke: jest.fn(),
  containerId: 'downloadFlatApp',
  cliIntegration: {
    cli: {
      available: true,
      version: '1.0.0',
      scriptPath: 'C:\\Yuna\\resources\\download-cli\\bin\\yuna-download.js',
      command:
        'node "C:\\Yuna\\resources\\download-cli\\bin\\yuna-download.js" list',
      builtinCommand:
        'node "C:\\Yuna\\resources\\download-cli\\bin\\yuna-download.js" list',
      globalCommandDetected: false,
      nodeRequirement: '>=22',
      endpointFile: 'C:\\Users\\me\\AppData\\Roaming\\Yuna\\aria2\\cli-endpoint.json',
    },
    protocols: {
      platform: 'win32',
      supported: true,
      yuna: true,
      magnet: false,
      settingsTarget: 'ms-settings:defaultapps',
    },
    extension: {
      directory: 'C:\\Yuna\\resources\\download-extension',
      available: true,
    },
  },
  cliIntegrationLoading: false,
  cliIntegrationAction: null,
  onRefreshCliIntegration: jest.fn(),
  onCopyCliCommand: jest.fn(),
  onOpenCliFolder: jest.fn(),
  onCopyExtensionPath: jest.fn(),
  onOpenExtensionFolder: jest.fn(),
  onInstallExtension: jest.fn(),
  onOpenProtocolSettings: jest.fn(),
  nativeHost: null,
  nativeHostLoading: false,
  nativeHostInstallLoading: false,
  nativeHostUninstallLoading: false,
  nativeHostIds: { chrome: '', edge: '', firefox: '' },
  nativeHostMessage: null,
  onRefreshNativeHost: jest.fn(),
  onInstallNativeHost: jest.fn(),
  onUninstallNativeHost: jest.fn(),
  onNativeHostIdChange: jest.fn(),
  desktopIntegration: null,
  desktopIntegrationLoading: false,
  desktopIntegrationInstallLoading: false,
  desktopIntegrationUninstallLoading: false,
  desktopIntegrationMessage: null,
  onRefreshDesktopIntegration: jest.fn(),
  onInstallDesktopIntegration: jest.fn(),
  onUninstallDesktopIntegration: jest.fn(),
  ...overrides,
});

/** 等待确认配对状态 */
const awaitingPair: PairStatusResult = {
  pairId: 'pair-1',
  status: 'awaiting-confirmation',
  expiresAt: Date.now() + 60_000,
  attemptsRemaining: 4,
  request: {
    browser: 'chromium',
    extensionId: 'a'.repeat(32),
    installationId: 'install-0001',
    origin: `chrome-extension://${'a'.repeat(32)}`,
    requestedAt: Date.now(),
  },
};

describe('IntegrationView', () => {
  it('展示桥状态、说明与可信扩展', () => {
    render(<IntegrationView {...createProps()} />);
    expect(screen.getByText('扩展集成')).toBeInTheDocument();
    expect(screen.getByText('http://127.0.0.1:17832')).toBeInTheDocument();
    expect(screen.getByText('ws://127.0.0.1:17832/ws')).toBeInTheDocument();
    expect(screen.getByText(/安装 Yuna 浏览器扩展后/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '浏览器下载接管' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/安装 install-0001/)).toBeInTheDocument();
    expect(screen.getByText('在线')).toBeInTheDocument();
  });

  it('生成配对码并展示一次性配对码', () => {
    const props = createProps();
    const { rerender } = render(<IntegrationView {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '生成配对码' }));
    expect(props.onStartPair).toHaveBeenCalledTimes(1);

    rerender(
      <IntegrationView
        {...props}
        pair={{
          pairId: 'pair-1',
          status: 'pending',
          code: 'ABCD2345',
          formattedCode: 'ABCD-2345',
          expiresAt: Date.now() + 120_000,
          attemptsRemaining: 5,
        }}
      />,
    );
    expect(screen.getByText('ABCD-2345')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新生成配对码' }));
    expect(props.onStartPair).toHaveBeenCalledTimes(2);
  });

  it('确认或拒绝待审批扩展', () => {
    const props = createProps({ pair: awaitingPair });
    render(<IntegrationView {...props} />);
    expect(screen.getAllByText(new RegExp('a{32}')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '允许' }));
    expect(props.onApprove).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
    expect(props.onDeny).toHaveBeenCalledTimes(1);
  });

  it('展示 CLI 状态并触发复制与打开操作', () => {
    const props = createProps();
    render(<IntegrationView {...props} />);
    expect(screen.getByText('下载 CLI')).toBeInTheDocument();
    expect(screen.getByText('1.0.0')).toBeInTheDocument();
    expect(screen.getByText(/Yuna\\aria2\\cli-endpoint.json/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '复制 CLI 命令' }));
    expect(props.onCopyCliCommand).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '打开 CLI 目录' }));
    expect(props.onOpenCliFolder).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '复制扩展路径' }));
    expect(props.onCopyExtensionPath).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '打开扩展目录' }));
    expect(props.onOpenExtensionFolder).toHaveBeenCalledTimes(1);
  });

  it('准备扩展清单并复制扩展 ID', () => {
    const onInstallExtension = jest.fn();
    const onPrepareManifest = jest.fn();
    const onCopyExtensionId = jest.fn();
    const onApplyDetectedIds = jest.fn();
    const onOpenExtensionStore = jest.fn();
    render(
      <IntegrationView
        {...createProps({
          onInstallExtension,
          onPrepareManifest,
          onCopyExtensionId,
          onApplyDetectedIds,
          onOpenExtensionStore,
        })}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '安装 / 更新扩展' }));
    expect(onInstallExtension).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole('button', { name: '准备 Chrome/Edge 清单' }),
    );
    expect(onPrepareManifest).toHaveBeenCalledWith('chrome');
    fireEvent.click(screen.getByRole('button', { name: '准备 Firefox 清单' }));
    expect(onPrepareManifest).toHaveBeenCalledWith('firefox');
    fireEvent.click(screen.getByRole('button', { name: '复制扩展 ID' }));
    expect(onCopyExtensionId).toHaveBeenCalledWith('a'.repeat(32));
    fireEvent.click(screen.getByRole('button', { name: '填入原生主机' }));
    expect(onApplyDetectedIds).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Chrome 应用商店' }));
    expect(onOpenExtensionStore).toHaveBeenCalledWith(
      'https://chromewebstore.google.com/search/yuna',
    );
  });

  it('修复或取消协议注册', () => {
    const onRepairProtocols = jest.fn();
    const onUnregisterProtocols = jest.fn();
    const props = createProps({
      onRepairProtocols,
      onUnregisterProtocols,
    });
    props.cliIntegration = props.cliIntegration
      ? {
          ...props.cliIntegration,
          protocols: {
            ...props.cliIntegration.protocols,
            mo: true,
            motrix: false,
          },
        }
      : null;
    render(<IntegrationView {...props} />);
    expect(screen.getByText('旧版 mo 协议')).toBeInTheDocument();
    expect(screen.getByText('旧版 motrix 协议')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '修复注册' }));
    expect(onRepairProtocols).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '取消注册' }));
    expect(onUnregisterProtocols).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(onUnregisterProtocols).toHaveBeenCalledTimes(1);
  });

  it('展示系统协议状态并打开默认应用设置', () => {
    const props = createProps();
    render(<IntegrationView {...props} />);
    expect(screen.getByText('系统协议')).toBeInTheDocument();
    expect(screen.getByText('已注册')).toBeInTheDocument();
    expect(screen.getAllByText('未注册').length).toBeGreaterThan(0);

    fireEvent.click(
      screen.getByRole('button', { name: '打开默认应用设置' }),
    );
    expect(props.onOpenProtocolSettings).toHaveBeenCalledTimes(1);
  });

  it('请求撤销并确认撤销', () => {
    const props = createProps();
    const { rerender } = render(<IntegrationView {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(props.onRequestRevoke).toHaveBeenCalledWith(CLIENT);

    rerender(<IntegrationView {...props} revokeTarget={CLIENT} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/撤销后该扩展/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /撤\s*销/ }));
    expect(props.onConfirmRevoke).toHaveBeenCalledTimes(1);
  });

  it('非 Linux 时禁用桌面集成操作并显示不支持', () => {
    const unsupported: DesktopIntegrationStatus = {
      supported: false,
      platform: 'win32',
      runtimeKind: 'unsupported',
      appImagePath: null,
      execPath: null,
      dataHome: 'C:\\Users\\me\\AppData\\Local',
      desktopEntryPath: '',
      iconPath: '',
      desktopEntryInstalled: false,
      iconInstalled: false,
      protocolHandlerInstalled: false,
      nativeHostInstalled: false,
      nativeHostBrowsers: [],
      warnings: ['当前平台不支持 Linux 桌面集成'],
    };
    render(<IntegrationView {...createProps({ desktopIntegration: unsupported })} />);
    expect(screen.getByText('Linux 桌面集成')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '安装桌面集成' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: '卸载桌面集成' }),
    ).toBeDisabled();
  });
});
