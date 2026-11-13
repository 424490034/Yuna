/** @jest-environment node */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import type { TorrentJobSnapshot } from '../../../../../torrent/types';
import cancelTorrentJobHandler from '../cancelJob';
import createTorrentJob from '../createJob';
import pickTorrentSource from '../pickSource';
import queryTorrentJobHandler from '../queryJob';

/** 打开目录对话框结果 */
const mockOpenDialog = jest.fn();

jest.mock('electron', () => ({
  dialog: {
    showOpenDialog: (...args: unknown[]) => mockOpenDialog(...args),
    showSaveDialog: jest.fn(),
  },
}));

/** 构造请求上下文 */
const createProps = <T>(mainWindow: BrowserWindow, body: unknown): T =>
  ({
    mainWindow,
    requestBody: { body },
  }) as unknown as T;

/**
 * 等待作业结束
 * @param id 作业标识
 * @returns 最终快照
 */
const waitForJob = async (id: string): Promise<TorrentJobSnapshot> => {
  for (let index = 0; index < 200; index += 1) {
    const snapshot = await queryTorrentJobHandler(
      createProps<Parameters<typeof queryTorrentJobHandler>[0]>(
        {} as BrowserWindow,
        { id },
      ),
    );
    if (snapshot && snapshot.state !== 'hashing') {
      return snapshot;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('等待作业超时');
};

describe('创建种子 nodeServer handler', () => {
  // 未选择来源时拒绝创建
  it('未选择来源时拒绝创建作业', async () => {
    await expect(
      createTorrentJob(
        createProps<Parameters<typeof createTorrentJob>[0]>(
          {} as BrowserWindow,
          {
            source: { path: '/tmp/source', kind: 'directory' },
            options: {},
          },
        ),
      ),
    ).rejects.toThrow('请重新选择种子来源');
  });

  // 选择来源、创建、查询与取消串联
  it('选择来源后创建并可查询作业', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-handler-'));
    try {
      await writeFile(path.join(root, 'a.txt'), 'hello');
      const mainWindow = {} as BrowserWindow;
      mockOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: [root],
      });
      const picked = await pickTorrentSource(
        createProps<Parameters<typeof pickTorrentSource>[0]>(mainWindow, {
          kind: 'directory',
        }),
      );
      expect(picked?.path).toBe(root);
      const created = await createTorrentJob(
        createProps<Parameters<typeof createTorrentJob>[0]>(mainWindow, {
          source: { path: root, kind: 'directory' },
          options: { pieceLength: 16 * 1024 },
        }),
      );
      const snapshot = await waitForJob(created.id);
      expect(snapshot.state).toBe('ready');
      const cancelled = await cancelTorrentJobHandler(
        createProps<Parameters<typeof cancelTorrentJobHandler>[0]>(
          mainWindow,
          { id: created.id },
        ),
      );
      expect(cancelled.cancelled).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 用户取消选择时返回空
  it('取消选择来源时返回空', async () => {
    mockOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    const result = await pickTorrentSource(
      createProps<Parameters<typeof pickTorrentSource>[0]>(
        {} as BrowserWindow,
        { kind: 'file' },
      ),
    );
    expect(result).toBeNull();
  });
});
