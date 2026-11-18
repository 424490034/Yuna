import { formatBytes } from '../../pages/Downloads/utils';
import { formatBytes as formatTorrentBytes } from '../../pages/CreateTorrent/utils';
import { setByteUnitMode } from '../byteUnits';

describe('byte units', () => {
  afterEach(() => {
    setByteUnitMode('binary');
  });

  it('默认使用二进制换算', () => {
    setByteUnitMode('binary');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1_000_000)).toBe('976.6 KB');
  });

  it('十进制模式下按 1000 换算', () => {
    setByteUnitMode('decimal');
    expect(formatBytes(1000)).toBe('1.0 KB');
    expect(formatBytes(1_000_000)).toBe('1.0 MB');
  });

  it('种子页单位随模式切换', () => {
    setByteUnitMode('binary');
    expect(formatTorrentBytes(1024)).toBe('1.0 KiB');
    setByteUnitMode('decimal');
    expect(formatTorrentBytes(1000)).toBe('1.0 KB');
  });
});
