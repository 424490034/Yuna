import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MediaToolsPanel } from '../components/MediaToolsPanel';

/** 状态样例类型 */
interface MockStatus {
  /** 是否可用 */
  available: boolean;
  /** 来源 */
  source: string;
  /** ffmpeg 路径 */
  ffmpegPath: string | null;
  /** ffprobe 路径 */
  ffprobePath: string | null;
  /** 校验状态 */
  verification?: {
    status: 'verified' | 'unverified' | 'failed';
    message: string;
    ffmpeg: {
      status: 'verified' | 'unverified' | 'failed';
      message: string;
      trust: { requiresUserAction: boolean; message: string | null };
    } | null;
    ffprobe: null;
  } | null;
}

/** 当前状态样例 */
let mockStatus: MockStatus = {
  available: true,
  source: 'system-path',
  ffmpegPath: 'C:/tools/ffmpeg.exe',
  ffprobePath: 'C:/tools/ffprobe.exe',
  verification: {
    status: 'verified',
    message: 'FFmpeg 校验通过（SHA-256）',
    ffmpeg: {
      status: 'verified',
      message: 'FFmpeg 校验通过（SHA-256）',
      trust: { requiresUserAction: false, message: null },
    },
    ffprobe: null,
  },
};

/** 刷新回调 */
const mockRefetch = jest.fn().mockResolvedValue({ data: mockStatus });

/** 安装回调 */
const mockInstall = jest.fn().mockResolvedValue({
  data: {
    available: true,
    started: false,
    source: 'system-path',
    ffmpegPath: 'C:/tools/ffmpeg.exe',
    ffprobePath: 'C:/tools/ffprobe.exe',
    message: '',
  },
});

jest.mock('../../../../../apis/aria2/media', () => ({
  useGetMediaToolsStatus: () => [
    {
      loading: false,
      data: mockStatus,
    },
    mockRefetch,
  ],
  useInstallMediaFfmpeg: () => [{ loading: false }, mockInstall],
}));

jest.mock('../../../../../apis/basicsOrder', () => ({
  useProjectOpenExplorer: () => [{}, jest.fn()],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  }),
}));

jest.mock('../../../../../utils/copy', () => ({
  copyText: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockStatus = {
    available: true,
    source: 'system-path',
    ffmpegPath: 'C:/tools/ffmpeg.exe',
    ffprobePath: 'C:/tools/ffprobe.exe',
    verification: {
      status: 'verified',
      message: 'FFmpeg 校验通过（SHA-256）',
      ffmpeg: {
        status: 'verified',
        message: 'FFmpeg 校验通过（SHA-256）',
        trust: { requiresUserAction: false, message: null },
      },
      ffprobe: null,
    },
  };
  mockRefetch.mockResolvedValue({ data: mockStatus });
});

describe('MediaToolsPanel', () => {
  it('展示 FFmpeg 与 FFprobe 状态', () => {
    render(<MediaToolsPanel />);
    expect(screen.getByText('FFmpeg 可用')).toBeInTheDocument();
    expect(screen.getByText('FFprobe 可用')).toBeInTheDocument();
    expect(screen.getByText('已验证')).toBeInTheDocument();
    expect(screen.getByText('C:/tools/ffmpeg.exe')).toBeInTheDocument();
  });

  it('缺失 FFmpeg 时可触发安装并刷新状态', async () => {
    mockStatus = {
      available: false,
      source: 'none',
      ffmpegPath: null,
      ffprobePath: null,
    };
    mockRefetch.mockResolvedValue({ data: mockStatus });

    render(<MediaToolsPanel />);
    fireEvent.click(screen.getByText('安装 FFmpeg'));

    await waitFor(() => {
      expect(mockInstall).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mockRefetch).toHaveBeenCalled();
    });
  });
});
