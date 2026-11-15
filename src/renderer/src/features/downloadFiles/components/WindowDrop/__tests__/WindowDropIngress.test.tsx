import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { isTorrentFile, WindowDropIngress } from '..';

/** 入队种子回调 */
const mockEnqueueTorrents = jest.fn();
/** 打开新建任务回调 */
const mockOpenAddTaskWithPrefill = jest.fn();

jest.mock('../../../providers/useDownloadCenterNav', () => ({
  useDownloadCenterNav: () => ({
    addTaskOpen: false,
    enqueueTorrents: mockEnqueueTorrents,
    openAddTaskWithPrefill: mockOpenAddTaskWithPrefill,
  }),
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    error: jest.fn(),
    warning: jest.fn(),
  }),
}));

describe('WindowDropIngress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('识别 .torrent 文件', () => {
    expect(isTorrentFile(new File(['x'], 'a.torrent'))).toBe(true);
    expect(isTorrentFile(new File(['x'], 'a.zip'))).toBe(false);
  });

  it('拖入种子文件后打开新建任务', async () => {
    render(<WindowDropIngress />);
    fireEvent.drop(window, {
      dataTransfer: {
        files: [new File(['torrent'], 'demo.torrent')],
        types: ['Files'],
        getData: () => '',
      },
    });
    await waitFor(() => {
      expect(mockEnqueueTorrents).toHaveBeenCalledWith([
        { name: 'demo.torrent', base64: 'dG9ycmVudA==' },
      ]);
    });
  });

  it('拖入链接后打开新建任务并预填地址', async () => {
    render(<WindowDropIngress />);
    fireEvent.drop(window, {
      dataTransfer: {
        files: [],
        types: ['text/plain'],
        getData: () => 'https://example.com/demo.zip',
      },
    });
    await waitFor(() => {
      expect(mockOpenAddTaskWithPrefill).toHaveBeenCalledWith({
        url: 'https://example.com/demo.zip',
      });
    });
  });
});
