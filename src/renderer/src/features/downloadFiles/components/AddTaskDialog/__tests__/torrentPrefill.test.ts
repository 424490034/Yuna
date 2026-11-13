import { act, renderHook } from '@testing-library/react';
import { useTorrentFiles } from '../hooks/useTorrentFiles';

const mockMessageError = jest.fn();

jest.mock('../../../../../apis/aria2/downloader', () => {
  const parseTorrent = jest.fn(
    async (input: { data: { torrent: string } }) => ({
      data: {
        name: input.data.torrent,
        infoHash: input.data.torrent,
        totalLength: 1,
        files: [{ index: 1, path: 'file.bin', length: 1 }],
      },
    }),
  );
  return { useParseTorrent: () => [null, parseTorrent] };
});

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    error: mockMessageError,
    warning: jest.fn(),
    info: jest.fn(),
    success: jest.fn(),
  }),
}));

describe('useTorrentFiles.addTorrentPayloads', () => {
  beforeAll(() => {
    if (typeof globalThis.crypto.randomUUID !== 'function') {
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: jest.fn(() => 'test-uuid'),
        configurable: true,
      });
    }
  });

  it('按顺序接收系统入口种子预填', async () => {
    const onFilesAdded = jest.fn();
    const { result } = renderHook(() => useTorrentFiles(onFilesAdded));

    await act(async () => {
      await result.current.addTorrentPayloads([
        { name: 'a.torrent', base64: 'YQ==' },
        { name: 'b.torrent', base64: 'Yg==' },
      ]);
    });

    expect(onFilesAdded).toHaveBeenCalledTimes(1);
    expect(mockMessageError).not.toHaveBeenCalled();
    expect(result.current.entries.map((entry) => entry.name)).toEqual([
      'a.torrent',
      'b.torrent',
    ]);
    expect(result.current.entries.map((entry) => entry.selected)).toEqual([
      [1],
      [1],
    ]);
  });

  it('空预填不触发文件添加回调', async () => {
    const onFilesAdded = jest.fn();
    const { result } = renderHook(() => useTorrentFiles(onFilesAdded));

    await act(async () => {
      await result.current.addTorrentPayloads([]);
    });

    expect(onFilesAdded).not.toHaveBeenCalled();
    expect(result.current.entries).toEqual([]);
  });
});
