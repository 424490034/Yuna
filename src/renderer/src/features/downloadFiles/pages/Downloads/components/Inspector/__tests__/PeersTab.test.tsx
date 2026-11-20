import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { PeersTab } from '../PeersTab';
import type { PeerInfo } from '../../../../../../../apis/aria2/query';

/** 节点地理查询 mock，保持引用稳定 */
const mockLookupPeerGeo = jest.fn();

jest.mock('../../../../../../../apis/aria2/query', () => ({
  useLookupPeerGeo: () => [{}, mockLookupPeerGeo],
}));

jest.mock('../../../../../../../apis/aria2/app', () => ({
  useLoadPreferences: () => [{ data: { user: {} } }],
}));

/**
 * 构造节点
 * @param index 序号
 * @returns 节点信息
 */
const createPeer = (index: number): PeerInfo => ({
  peerId: `peer-${index}`,
  ip: `10.0.${Math.floor(index / 250)}.${index % 250}`,
  port: `${6000 + index}`,
  bitfield: '',
  amChoking: 'false',
  peerChoking: 'false',
  downloadSpeed: '1024',
  uploadSpeed: '512',
  seeder: 'false',
});

describe('PeersTab', () => {
  beforeEach(() => {
    mockLookupPeerGeo.mockResolvedValue({ data: { results: [] } });
  });

  it('千级节点首屏只渲染上限行并可增量加载', () => {
    const peers = Array.from({ length: 250 }, (_unused, index) =>
      createPeer(index),
    );

    render(<PeersTab peers={peers} />);

    expect(screen.getAllByTitle(/^10\.0\./)).toHaveLength(100);
    expect(screen.getByText('更多')).toBeInTheDocument();

    fireEvent.click(screen.getByText('更多'));
    expect(screen.getAllByTitle(/^10\.0\./)).toHaveLength(200);

    fireEvent.click(screen.getByText('更多'));
    expect(screen.getAllByTitle(/^10\.0\./)).toHaveLength(250);
    expect(screen.queryByText('更多')).not.toBeInTheDocument();
  });

  it('无节点时展示空态', () => {
    render(<PeersTab peers={[]} />);

    expect(screen.getByText('暂无连接节点')).toBeInTheDocument();
    expect(screen.queryByText('更多')).not.toBeInTheDocument();
  });
});
