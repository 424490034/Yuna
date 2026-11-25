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
    ffmpeg: { status: 'verified' | 'unverified' | 'failed'; message: string } | null;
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
    ffmpeg: { status: 'verified', message: 'FFmpeg 校验通过（SHA-256）' },
    ffprobe: null,
  },
};

/** 刷新回调 */
const mockRefetch = jest.fn().mockResolvedValue({ data: mockStatus });

jest.mock('../../../../../apis/aria2/media', () => ({
  useGetMediaToolsStatus: () => [{ loading: false, data: mockStatus }, mockRefetch],
}));

jest.mock('../../../../../apis/basicsOrder', () => ({
  useProjectOpenExplorer: () => [{}, jest.fn()],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({ success: jest.fn(), error: jest.fn(), info: jest.fn() }),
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
      ffmpeg: { status: 'verified', message: 'FFmpeg 校验通过（SHA-256）' },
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

  it('来源为本地模型时展示对应来源名', () => {
    mockStatus = { ...mockStatus, source: 'local-model' };
    render(<MediaToolsPanel />);
    expect(screen.getByText('本地模型')).toBeInTheDocument();
  });

  it('缺失 FFmpeg 时不再提供安装按钮，只保留刷新', async () => {
    mockStatus = {
      available: false,
      source: 'none',
      ffmpegPath: null,
      ffprobePath: null,
    };
    mockRefetch.mockResolvedValue({ data: mockStatus });

    render(<MediaToolsPanel />);
    expect(screen.queryByText('安装 FFmpeg')).toBeNull();
    fireEvent.click(screen.getByText('刷新'));

    await waitFor(() => {
      expect(mockRefetch).toHaveBeenCalledTimes(1);
    });
  });
});
