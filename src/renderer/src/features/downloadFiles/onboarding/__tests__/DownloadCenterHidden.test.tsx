import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DownloadFilesWindow } from '../../DownloadFilesWindow';
import { DISCLAIMER_VERSION } from '../types';

/** 当前窗口状态 */
const mockWindowState = {
  icon: 'downloadFlat',
  hide: false,
  action: 'DOWNLOAD_FILES',
  size: 'full',
  max: null,
  z: 1,
  dim: {},
};

/** 派发器 mock */
const mockDispatch = jest.fn();

jest.mock('react-redux', () => ({
  useSelector: () => mockWindowState,
  useDispatch: () => mockDispatch,
}));

jest.mock('../../../../components/MoveSize', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../../../../components/TotpVerify/TotpVerifyGate', () => ({
  TotpVerifyGate: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('../../../../providers/windowWrapperConfig', () => ({
  WindowWrapperConfigProvider: ({
    children,
  }: {
    children: React.ReactNode;
  }) => children,
}));

jest.mock('../../providers/useDownloadCenterNav', () => ({
  DownloadCenterNavProvider: ({
    children,
  }: {
    children: React.ReactNode;
  }) => children,
}));

jest.mock('../../commands/DownloadCommandProvider', () => ({
  DownloadCommandProvider: ({
    children,
  }: {
    children: React.ReactNode;
  }) => children,
  useDownloadCommandUi: () => ({
    openPalette: jest.fn(),
    openShortcuts: jest.fn(),
    setTaskContext: jest.fn(),
  }),
}));

jest.mock('../../styles/tokens', () => {
  const actual = jest.requireActual('../../styles/tokens');
  return {
    ...actual,
    DownloaderGlobalStyle: () => null,
  };
});

jest.mock('../../components/Sidebar', () => ({
  Sidebar: () => null,
}));

jest.mock('../../layout/Content', () => ({
  Content: () => 'download center content',
}));

jest.mock('../../components/AddTaskDialog', () => ({
  AddTaskDialog: () => null,
}));

jest.mock('../../components/WindowDrop', () => ({
  WindowDropIngress: () => null,
}));

describe('DownloadFilesWindow onboarding gate', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockWindowState.hide = false;
    mockDispatch.mockClear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('窗口隐藏时不渲染引导门禁与内容', () => {
    mockWindowState.hide = true;
    render(<DownloadFilesWindow />);
    expect(screen.queryByText('使用须知')).not.toBeInTheDocument();
    expect(screen.queryByText('download center content')).not.toBeInTheDocument();
  });

  it('窗口显示且未确认时渲染引导门禁', () => {
    render(<DownloadFilesWindow />);
    expect(screen.getByText('使用须知')).toBeInTheDocument();
    expect(screen.queryByText('download center content')).not.toBeInTheDocument();
  });

  it('拒绝免责声明时关闭下载中心窗口', async () => {
    render(<DownloadFilesWindow />);
    fireEvent.click(screen.getByRole('button', { name: '不同意' }));
    await waitFor(() =>
      expect(mockDispatch).toHaveBeenCalledWith({
        type: 'DOWNLOAD_FILES',
        payload: 'close',
      }),
    );
  });

  it('窗口显示且已确认时直接渲染内容', () => {
    window.localStorage.setItem(
      'download-center-onboarding',
      JSON.stringify({
        version: DISCLAIMER_VERSION,
        acceptedAt: new Date().toISOString(),
        locale: 'zh-CN',
      }),
    );
    render(<DownloadFilesWindow />);
    expect(screen.getByText('download center content')).toBeInTheDocument();
    expect(screen.queryByText('使用须知')).not.toBeInTheDocument();
  });
});
