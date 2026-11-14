import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyBtFiles } from '../btVerifier';
import { buildSyntheticTorrent } from './helpers/torrentFactory';

/** 临时目录列表 */
let tempDirs: string[] = [];

/** 创建临时目录 */
const makeTemp = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'bt-verifier-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  tempDirs = [];
});

describe('verifyBtFiles', () => {
  it('校验完整的单文件任务', async () => {
    const dir = await makeTemp();
    const data = Buffer.from('0123456789');
    const filePath = join(dir, 'one.bin');
    await writeFile(filePath, data);
    const torrent = buildSyntheticTorrent({
      name: 'one.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['one.bin'], data }],
    }).torrent;

    const result = await verifyBtFiles({ torrent, payloadRoot: filePath });

    expect(result).toEqual({
      complete: true,
      checkedPieces: 3,
      totalPieces: 3,
      validPieces: 3,
      missingFiles: [],
      invalidFiles: [],
    });
  });

  it('记录缺失文件并判定不完整', async () => {
    const dir = await makeTemp();
    const data = Buffer.from('abcd');
    const torrent = buildSyntheticTorrent({
      name: 'missing.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['missing.bin'], data }],
    }).torrent;

    const result = await verifyBtFiles({
      torrent,
      payloadRoot: join(dir, 'missing.bin'),
    });

    expect(result.complete).toBe(false);
    expect(result.missingFiles).toEqual(['missing.bin']);
    expect(result.checkedPieces).toBe(1);
    expect(result.validPieces).toBe(0);
  });

  it('记录大小不符文件', async () => {
    const dir = await makeTemp();
    const data = Buffer.from('01234567');
    const filePath = join(dir, 'bad.bin');
    await writeFile(filePath, data.subarray(0, 3));
    const torrent = buildSyntheticTorrent({
      name: 'bad.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['bad.bin'], data }],
    }).torrent;

    const result = await verifyBtFiles({ torrent, payloadRoot: filePath });

    expect(result.complete).toBe(false);
    expect(result.invalidFiles).toEqual(['bad.bin']);
    expect(result.validPieces).toBe(0);
  });

  it('取消信号在开始后立即拒绝', async () => {
    const dir = await makeTemp();
    const data = Buffer.from('abcd');
    const filePath = join(dir, 'cancel.bin');
    await writeFile(filePath, data);
    const torrent = buildSyntheticTorrent({
      name: 'cancel.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['cancel.bin'], data }],
    }).torrent;
    const controller = new AbortController();
    controller.abort();

    await expect(
      verifyBtFiles({ torrent, payloadRoot: filePath, signal: controller.signal }),
    ).rejects.toThrow();
  });

  it('多文件仅校验选中文件覆盖的分片', async () => {
    const dir = await makeTemp();
    const root = join(dir, 'root');
    await mkdir(root, { recursive: true });
    const first = Buffer.from('abcd');
    const second = Buffer.from('efgh');
    await writeFile(join(root, 'a.bin'), first);
    const torrent = buildSyntheticTorrent({
      name: 'root',
      pieceLength: 4,
      multiFile: true,
      files: [
        { path: ['root', 'a.bin'], data: first },
        { path: ['root', 'b.bin'], data: second },
      ],
    }).torrent;

    const result = await verifyBtFiles({
      torrent,
      payloadRoot: root,
      selectedFiles: [0],
    });

    expect(result.totalPieces).toBe(1);
    expect(result.checkedPieces).toBe(1);
    expect(result.validPieces).toBe(1);
    expect(result.complete).toBe(true);
    expect(result.missingFiles).toEqual([]);
  });

  it('填充文件按零字节参与分片校验', async () => {
    const dir = await makeTemp();
    const root = join(dir, 'root');
    await mkdir(root, { recursive: true });
    const data = Buffer.from('abcdefgh');
    await writeFile(join(root, 'a.bin'), data);
    const torrent = buildSyntheticTorrent({
      name: 'root',
      pieceLength: 4,
      multiFile: true,
      files: [
        { path: ['root', 'a.bin'], data },
        { path: ['root', 'pad.bin'], data: Buffer.alloc(4), attr: 'p' },
      ],
    }).torrent;

    const result = await verifyBtFiles({ torrent, payloadRoot: root });

    expect(result.complete).toBe(true);
    expect(result.checkedPieces).toBe(3);
    expect(result.validPieces).toBe(3);
  });

  it('未选中文件存在但大小不符时记录损坏', async () => {
    const dir = await makeTemp();
    const root = join(dir, 'root');
    await mkdir(root, { recursive: true });
    const first = Buffer.from('abcd');
    const second = Buffer.from('efgh');
    await writeFile(join(root, 'a.bin'), first);
    await writeFile(join(root, 'b.bin'), second.subarray(0, 2));
    const torrent = buildSyntheticTorrent({
      name: 'root',
      pieceLength: 4,
      multiFile: true,
      files: [
        { path: ['root', 'a.bin'], data: first },
        { path: ['root', 'b.bin'], data: second },
      ],
    }).torrent;

    const result = await verifyBtFiles({
      torrent,
      payloadRoot: root,
      selectedFiles: [0],
    });

    expect(result.invalidFiles).toEqual(['b.bin']);
    expect(result.checkedPieces).toBe(1);
    expect(result.validPieces).toBe(1);
    expect(result.complete).toBe(false);
  });

  it('按分片进度持续回调', async () => {
    const dir = await makeTemp();
    const data = Buffer.from('01234567');
    const filePath = join(dir, 'progress.bin');
    await writeFile(filePath, data);
    const torrent = buildSyntheticTorrent({
      name: 'progress.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['progress.bin'], data }],
    }).torrent;
    const progress: Array<[number, number]> = [];

    await verifyBtFiles({
      torrent,
      payloadRoot: filePath,
      onProgress: (checked, total) => progress.push([checked, total]),
    });

    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});
