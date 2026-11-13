import { join } from 'node:path';
import { parseTorrentDetail } from '../btTorrent';
import {
  buildPieces,
  buildSyntheticTorrent,
  buildTorrentFromInfo,
  encodeBencode,
} from './helpers/torrentFactory';
import type { BencodeValue } from './helpers/torrentFactory';

/** 构建带指定路径的非法种子 */
const buildInvalidPathTorrent = (path: string[]): Buffer => {
  const data = Buffer.from([1]);
  const info: Record<string, BencodeValue> = {
    name: 'root',
    'piece length': 4,
    pieces: buildPieces(data, 4),
    files: [{ length: 1, path }],
  };
  return buildTorrentFromInfo(info).torrent;
};

describe('parseTorrentDetail', () => {
  it('解析单文件种子并保留分片原始字节', () => {
    const data = Buffer.from('hello');
    const source = buildSyntheticTorrent({
      name: 'file.txt',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['file.txt'], data }],
    });

    const detail = parseTorrentDetail(source.torrent);

    expect(detail.name).toBe('file.txt');
    expect(detail.infoHash).toBe(source.infoHash);
    expect(detail.pieceLength).toBe(4);
    expect(detail.pieces.equals(source.pieces)).toBe(true);
    expect(detail.totalLength).toBe(5);
    expect(detail.multiFile).toBe(false);
    expect(detail.private).toBe(false);
    expect(detail.files).toEqual([
      {
        index: 0,
        pathComponents: ['file.txt'],
        pathInsideRoot: null,
        length: 5,
        padding: false,
      },
    ]);
  });

  it('解析多文件种子并计算根内路径', () => {
    const source = buildSyntheticTorrent({
      name: 'root',
      pieceLength: 4,
      multiFile: true,
      privateFlag: true,
      files: [
        { path: ['root', 'a.txt'], data: Buffer.from('abc') },
        { path: ['root', 'dir', 'b.bin'], data: Buffer.from('1234567') },
        {
          path: ['root', 'pad.bin'],
          data: Buffer.alloc(4),
          attr: 'p',
        },
      ],
    });

    const detail = parseTorrentDetail(source.torrent);

    expect(detail.multiFile).toBe(true);
    expect(detail.private).toBe(true);
    expect(detail.totalLength).toBe(14);
    expect(detail.files.map((file) => file.pathInsideRoot)).toEqual([
      'a.txt',
      join('dir', 'b.bin'),
      'pad.bin',
    ]);
    expect(detail.files.map((file) => file.padding)).toEqual([
      false,
      false,
      true,
    ]);
    expect(detail.files.map((file) => file.index)).toEqual([0, 1, 2]);
  });

  it('优先使用 name.utf-8', () => {
    const data = Buffer.from('a');
    const source = buildTorrentFromInfo({
      name: 'fallback',
      'name.utf-8': '中文名称',
      'piece length': 4,
      pieces: buildPieces(data, 4),
      length: 1,
    });

    expect(parseTorrentDetail(source.torrent).name).toBe('中文名称');
  });

  it.each([
    ['空组件', ['root', '']],
    ['上级组件', ['root', '..']],
    ['当前组件', ['root', '.']],
    ['正斜杠', ['root', 'a/b']],
    ['反斜杠', ['root', 'a\\b']],
    ['NUL', ['root', 'a\u0000b']],
    ['控制字符', ['root', 'a\u0001b']],
    ['Windows 非法字符', ['root', 'a:b']],
    ['结尾点', ['root', 'name.']],
    ['结尾空格', ['root', 'name ']],
    ['保留名', ['root', 'CON']],
    ['根名不一致', ['other', 'a.txt']],
  ])('拒绝非法路径：%s', (_label, path) => {
    expect(() => parseTorrentDetail(buildInvalidPathTorrent(path))).toThrow();
  });

  it('拒绝非字典根节点与缺失 info', () => {
    expect(() => parseTorrentDetail(encodeBencode(1))).toThrow('根节点');
    expect(() => parseTorrentDetail(encodeBencode({}))).toThrow('缺少 info');
  });

  it('拒绝缺失文件与非法长度', () => {
    const pieces = buildPieces(Buffer.alloc(1), 4);
    const noFile = buildTorrentFromInfo({
      name: 'root',
      'piece length': 4,
      pieces,
    });
    const negative = buildTorrentFromInfo({
      name: 'root',
      'piece length': 4,
      pieces,
      length: -1,
    });

    expect(() => parseTorrentDetail(noFile.torrent)).toThrow('长度非法');
    expect(() => parseTorrentDetail(negative.torrent)).toThrow('长度非法');
  });

  it('拒绝分片数量与总长度不一致', () => {
    const source = buildTorrentFromInfo({
      name: 'root',
      'piece length': 4,
      pieces: buildPieces(Buffer.alloc(1), 4),
      length: 100,
    });

    expect(() => parseTorrentDetail(source.torrent)).toThrow('分片数量');
  });
});
