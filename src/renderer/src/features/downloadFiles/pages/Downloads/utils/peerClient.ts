/** Azureus 客户端代码与名称映射 */
const CLIENT_NAME_MAP: Record<string, string> = {
  TR: 'Transmission',
  qB: 'qBittorrent',
  UT: 'µTorrent',
  LT: 'libtorrent',
  DE: 'Deluge',
  BT: 'BitTorrent',
  AZ: 'Azureus',
};

/** 节点状态字段 */
export interface PeerFlagSource {
  /** 本端是否阻塞对端 */
  amChoking?: string;
  /** 对端是否阻塞本端 */
  peerChoking?: string;
  /** 是否为做种节点 */
  seeder?: string;
}

/**
 * 解码百分号编码的 peerId
 * @param peerId 原始 peerId
 * @returns 解码后的 peerId
 */
const decodePeerId = (peerId: string): string => {
  if (!peerId.includes('%')) {
    return peerId;
  }
  try {
    return decodeURIComponent(peerId);
  } catch {
    return peerId;
  }
};

/**
 * 根据 peerId 识别客户端
 * @param peerId 节点标识
 * @returns 客户端名称，无法识别时返回“未知”
 */
export const formatPeerClient = (peerId: string): string => {
  const decoded = decodePeerId(peerId ?? '').trim();
  if (!decoded) {
    return '未知';
  }
  // Azureus 风格：-XX1234- 后接随机字节
  const matched = /^-([A-Za-z0-9]{2})[A-Za-z0-9]{4}-/.exec(decoded);
  if (!matched) {
    return '未知';
  }
  return CLIENT_NAME_MAP[matched[1]] ?? '未知';
};

/**
 * 组合节点状态标记
 * @param peer 节点状态字段
 * @returns 做种/下载与阻塞状态的简洁描述
 */
export const formatPeerFlags = (peer: PeerFlagSource): string => {
  const seeding = peer.seeder === 'true' ? '做种' : '下载';
  const amChoking = peer.amChoking === 'true' ? '本端阻塞' : '本端未阻塞';
  const peerChoking = peer.peerChoking === 'true' ? '对端阻塞' : '对端未阻塞';
  return [seeding, amChoking, peerChoking].join(' · ');
};
