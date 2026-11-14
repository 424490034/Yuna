import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CreateTorrentPage } from '../index';

/** 选择来源请求 */
const mockPickFetch = jest.fn();
/** 创建作业请求 */
const mockStartFetch = jest.fn();
/** 查询作业请求 */
const mockQueryFetch = jest.fn();
/** 取消作业请求 */
const mockCancelFetch = jest.fn();
/** 导出种子请求 */
const mockExportFetch = jest.fn();

jest.mock('../apis', () => ({
  usePickTorrentSource: () => [{ loading: false }, mockPickFetch],
  useStartTorrentJob: () => [{ loading: false }, mockStartFetch],
  useQueryTorrentJob: () => [{ loading: false }, mockQueryFetch],
  useCancelTorrentJob: () => [{ loading: false }, mockCancelFetch],
  useExportTorrent: () => [{ loading: false }, mockExportFetch],
}));

/** 选择目录来源 */
const pickDirectory = async () => {
  mockPickFetch.mockResolvedValue({
    data: { path: '/tmp/source', name: 'source', kind: 'directory' },
  });
  fireEvent.click(screen.getByRole('button', { name: /选择目录/ }));
  await screen.findByText('source');
};

/** 创建完成快照 */
const readySnapshot = {
  id: 'job-1',
  state: 'ready' as const,
  progress: { processed: 5, total: 5, currentFile: '' },
  result: {
    name: 'source',
    infoHash: 'a'.repeat(40),
    totalSize: 5,
    directory: true,
    fileCount: 1,
    pieceCount: 1,
    pieceLength: 16384,
  },
};

describe('CreateTorrentPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCancelFetch.mockResolvedValue({ data: { cancelled: true } });
    mockExportFetch.mockResolvedValue({
      data: { path: '/tmp/source.torrent', seeding: 'not-requested' },
    });
  });

  // 选择来源后启用创建并提交选项
  it('选择来源并提交创建选项', async () => {
    render(<CreateTorrentPage />);
    const createButton = screen.getByRole('button', { name: '创建种子' });
    expect(createButton).toBeDisabled();
    await pickDirectory();
    expect(createButton).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText('Tracker（每行一个）'), {
      target: { value: 'https://tracker.example.com/announce' },
    });
    mockStartFetch.mockResolvedValue({ data: { id: 'job-1' } });
    mockQueryFetch.mockResolvedValue({ data: readySnapshot });
    fireEvent.click(createButton);
    await screen.findByText('创建完成');
    expect(mockStartFetch).toHaveBeenCalledWith({
      data: {
        source: { path: '/tmp/source', kind: 'directory' },
        options: {
          trackers: ['https://tracker.example.com/announce'],
          webSeeds: [],
          comment: undefined,
          source: undefined,
          private: false,
          pieceLength: undefined,
        },
      },
    });
  });

  // 显示进度并允许取消
  it('展示哈希进度并取消作业', async () => {
    render(<CreateTorrentPage />);
    await pickDirectory();
    mockStartFetch.mockResolvedValue({ data: { id: 'job-2' } });
    mockQueryFetch.mockResolvedValue({
      data: {
        id: 'job-2',
        state: 'hashing',
        progress: { processed: 50, total: 100, currentFile: 'a.bin' },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建种子' }));
    await screen.findByText('正在计算分片哈希');
    await waitFor(() => expect(mockQueryFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '取消创建' }));
    await waitFor(() =>
      expect(mockCancelFetch).toHaveBeenCalledWith({ data: { id: 'job-2' } }),
    );
    await screen.findByText('已取消创建，可修改选项后重试。');
  });

  // 创建完成后保存种子
  it('创建完成后保存种子文件', async () => {
    render(<CreateTorrentPage />);
    await pickDirectory();
    mockStartFetch.mockResolvedValue({ data: { id: 'job-3' } });
    mockQueryFetch.mockResolvedValue({
      data: { ...readySnapshot, id: 'job-3' },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建种子' }));
    await screen.findByText('创建完成');
    fireEvent.click(screen.getByRole('button', { name: '保存种子文件' }));
    await waitFor(() =>
      expect(mockExportFetch).toHaveBeenCalledWith({
        data: { id: 'job-3', seed: false },
      }),
    );
    await screen.findByText(/已保存到/);
  });
});
