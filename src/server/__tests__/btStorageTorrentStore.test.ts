/**
 * @jest-environment node
 */
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSyntheticTorrent } from '../../main/utils/aria2/utils/__tests__/helpers/torrentFactory';
import {
  createPersistentTorrentStore,
} from '../core/btStorage/torrentStore';

/** 合成种子 */
const source = buildSyntheticTorrent({
  name: 'demo.bin',
  pieceLength: 4,
  multiFile: false,
  files: [{ path: ['demo.bin'], data: Buffer.from('abcdefgh') }],
});

describe('持久化种子存储', () => {
  let dataDir = '';

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'yuna-torrent-store-'));
  });

  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it('按 info hash 原子写入并可重新加载', async () => {
    const store = createPersistentTorrentStore({ dataDir });
    store.save(source.infoHash, source.torrent.toString('base64'));

    const target = path.join(
      dataDir,
      'aria2',
      'torrents',
      `${source.infoHash}.torrent`,
    );
    expect(existsSync(target)).toBe(true);
    expect(await readFile(target)).toEqual(source.torrent);

    const reloaded = createPersistentTorrentStore({ dataDir });
    const bytes = reloaded.findBytes(source.infoHash);
    expect(bytes).not.toBeNull();
    expect(bytes?.equals(source.torrent)).toBe(true);
    expect(reloaded.find(source.infoHash)).toBe(
      source.torrent.toString('base64'),
    );
  });

  it('拒绝非法 info hash 与超限内容', () => {
    const store = createPersistentTorrentStore({ dataDir, maxBytes: 8 });
    expect(() => store.save('../escape', 'YQ==')).toThrow('info hash');
    expect(() =>
      store.save(source.infoHash, source.torrent.toString('base64')),
    ).toThrow('超过上限');
  });

  it('未知种子返回空且不创建文件', () => {
    const store = createPersistentTorrentStore({ dataDir });
    expect(store.findBytes('a'.repeat(40))).toBeNull();
    expect(store.has(source.infoHash)).toBe(false);
  });
});
