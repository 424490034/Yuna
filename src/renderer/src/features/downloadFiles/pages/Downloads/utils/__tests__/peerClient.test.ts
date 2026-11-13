import { formatPeerClient, formatPeerFlags } from '../peerClient';

describe('节点客户端解析', () => {
  it('识别常见 Azureus 客户端前缀', () => {
    expect(formatPeerClient('-TR2940-abcdefghijkl')).toBe('Transmission');
    expect(formatPeerClient('-qB4600-abcdefghijkl')).toBe('qBittorrent');
    expect(formatPeerClient('-UT3410-abcdefghijkl')).toBe('µTorrent');
    expect(formatPeerClient('-LT0D80-abcdefghijkl')).toBe('libtorrent');
    expect(formatPeerClient('-DE13F0-abcdefghijkl')).toBe('Deluge');
    expect(formatPeerClient('-BT0000-abcdefghijkl')).toBe('BitTorrent');
  });

  it('解码百分号编码的 peerId', () => {
    expect(formatPeerClient('%2DTR2940%2Dabcdefghijkl')).toBe('Transmission');
  });

  it('无法识别时返回未知', () => {
    expect(formatPeerClient('')).toBe('未知');
    expect(formatPeerClient('abcdefghijklmnopqrst')).toBe('未知');
    expect(formatPeerClient('-ZZ9999-abcdefghijkl')).toBe('未知');
  });
});

describe('节点状态组合', () => {
  it('组合做种与阻塞状态', () => {
    expect(
      formatPeerFlags({
        seeder: 'true',
        amChoking: 'false',
        peerChoking: 'false',
      }),
    ).toBe('做种 · 本端未阻塞 · 对端未阻塞');
    expect(
      formatPeerFlags({
        seeder: 'false',
        amChoking: 'true',
        peerChoking: 'true',
      }),
    ).toBe('下载 · 本端阻塞 · 对端阻塞');
  });

  it('字段缺失按下载且未阻塞处理', () => {
    expect(formatPeerFlags({})).toBe('下载 · 本端未阻塞 · 对端未阻塞');
  });
});
