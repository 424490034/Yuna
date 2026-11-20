jest.mock('../../../nodeServer/utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));

import { loadBtDuplicateCandidates } from '../magnetMetadataRuntime';
import {
  clearMagnetMetadataProviders,
  setMagnetMetadataProviders,
} from '../magnetMetadataProvider';
import type { MagnetMetadataEngine } from '../magnetMetadataTypes';

/** 候选查询测试引擎 */
interface CandidateTestEngine extends MagnetMetadataEngine {
  fetchDownloadingTaskList: jest.Mock;
  fetchStoppedTaskList: jest.Mock;
  getOption: jest.Mock;
}

describe('magnet metadata runtime', () => {
  afterEach(() => {
    clearMagnetMetadataProviders();
  });

  it('候选查询保留 engine 绑定', async () => {
    const engine = {
      addUri: jest.fn(),
      addTorrent: jest.fn(),
      forceRemoveTask: jest.fn(),
      removeTaskResult: jest.fn(),
      fetchDownloadingTaskList: jest.fn(function (this: unknown) {
        if (this !== engine) {
          throw new TypeError('lost engine this');
        }
        return Promise.resolve([
          {
            gid: 'gid-1',
            status: 'active',
            dir: 'C:/downloads',
            infoHash: 'abc123',
            files: [{ path: 'C:/downloads/file.bin' }],
          },
        ]);
      }),
      fetchStoppedTaskList: jest.fn(function (this: unknown) {
        if (this !== engine) {
          throw new TypeError('lost engine this');
        }
        return Promise.resolve([]);
      }),
      getOption: jest.fn(async () => ({})),
    } as unknown as CandidateTestEngine;
    setMagnetMetadataProviders({ getEngine: () => engine });

    const candidates = await loadBtDuplicateCandidates('abc123');

    expect(candidates).toHaveLength(1);
    expect(candidates[0].gid).toBe('gid-1');
  });
});
