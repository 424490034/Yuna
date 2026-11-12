import { createHash } from 'node:crypto';
import { parseTorrentMetadata } from '../torrent';

/**
 * 构造单文件种子
 * @returns 种子 base64
 */
const createSingleFileTorrent = () => {
  const info =
    'd6:lengthi5e4:name8:file.txt12:piece lengthi16384e6:pieces0:e';
  const raw = Buffer.from(`d4:info${info}e`);
  return { raw, base64: raw.toString('base64'), info };
};

describe('parseTorrentMetadata', () => {
  it('解析单文件种子并计算 info hash', () => {
    const { raw, base64, info } = createSingleFileTorrent();
    const start = raw.indexOf('4:info') + '4:info'.length;
    const expectedHash = createHash('sha1')
      .update(raw.subarray(start, start + info.length))
      .digest('hex');

    const result = parseTorrentMetadata(base64);

    expect(result.name).toBe('file.txt');
    expect(result.totalLength).toBe(5);
    expect(result.files).toEqual([
      { index: 1, path: 'file.txt', length: 5 },
    ]);
    expect(result.infoHash).toBe(expectedHash);
  });

  it('解析多文件种子', () => {
    const info =
      'd5:filesld6:lengthi3e4:pathl5:a.txteed6:lengthi7e4:pathl5:b.txteee4:name4:roote';
    const base64 = Buffer.from(`d4:info${info}e`).toString('base64');

    const result = parseTorrentMetadata(base64);

    expect(result.name).toBe('root');
    expect(result.totalLength).toBe(10);
    expect(result.files).toEqual([
      { index: 1, path: 'a.txt', length: 3 },
      { index: 2, path: 'b.txt', length: 7 },
    ]);
  });

  it('拒绝非法种子数据', () => {
    expect(() => parseTorrentMetadata('')).toThrow('种子数据为空');
    expect(() =>
      parseTorrentMetadata(Buffer.from('not-a-torrent').toString('base64')),
    ).toThrow();
  });
});
