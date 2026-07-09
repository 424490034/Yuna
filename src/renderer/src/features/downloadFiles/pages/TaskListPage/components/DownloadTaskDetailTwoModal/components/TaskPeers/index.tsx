import React, { useMemo } from 'react';
import { Table, Tag, Progress, Typography } from 'antd';
import {
  UploadOutlined,
  DownloadOutlined,
  GlobalOutlined,
  UserOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';
import { type PeerInfo } from '../../../../../../../../apis/aria2/query'
import type { ColumnsType } from 'antd/es/table'

interface TaskPeersProps {
  peers?: PeerInfo[];
}

const Container = styled.div`
  .ant-table {
    font-size: ${FontSize.Small};
  }

  .ant-table-thead > tr > th {
    background: ${Color.Background};
    font-weight: ${FontWeight.Medium};
  }
`;

const PeerInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const PeerIcon = styled.span`
  color: ${Color.TextSecondary};
`;

const SpeedInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

const SummaryInfo = styled.div`
  margin-top: 16px;
  padding: 12px;
  background: ${Color.Background};
  border-radius: 6px;
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const getCountryFlag = (countryCode?: string): string => {
  if (!countryCode || countryCode.length !== 2) return '🌍';

  // 将国家代码转换为旗帜emoji
  const codePoints = countryCode
    .toUpperCase()
    .split('')
    .map((char) => 127397 + char.charCodeAt(0));

  return String.fromCodePoint(...codePoints);
};

const getPeerStatus = (peer: PeerInfo): { color: string; text: string } => {
  if (peer.amChoking === 'true' && peer.peerChoking === 'true') {
    return { color: 'red', text: '双向阻塞' };
  }
  if (peer.amChoking === 'true') {
    return { color: 'orange', text: '本地阻塞' };
  }
  if (peer.peerChoking === 'true') {
    return { color: 'orange', text: '远程阻塞' };
  }
  return { color: 'green', text: '正常连接' };
};

// 扩展 PeerInfo，包含可选的国家和客户端版本信息，以及派生字段
type ProcessedPeer = (PeerInfo & { country?: string; version?: string }) & {
  key: string;
  downloadSpeed: number;
  uploadSpeed: number;
  progress: number;
  status: { color: string; text: string };
};

export const TaskPeers: React.FC<TaskPeersProps> = ({ peers = [] }) => {
  const processedPeers: ProcessedPeer[] = useMemo(() => {
    return peers.map((peer, index) => {
      const downloadSpeed = parseInt(peer.downloadSpeed || '0');
      const uploadSpeed = parseInt(peer.uploadSpeed || '0');
      const progress = parseFloat(peer.bitfield || '0');
      const status = getPeerStatus(peer);

      return {
        ...peer,
        key: peer.peerId || index.toString(),
        downloadSpeed,
        uploadSpeed,
        progress,
        status,
      } as ProcessedPeer;
    });
  }, [peers]);

  const summary = useMemo(() => {
    const totalDownloadSpeed = processedPeers.reduce(
      (sum, peer) => sum + peer.downloadSpeed,
      0,
    );
    const totalUploadSpeed = processedPeers.reduce(
      (sum, peer) => sum + peer.uploadSpeed,
      0,
    );
    const activePeers = processedPeers.filter(
      (peer) => peer.downloadSpeed > 0 || peer.uploadSpeed > 0,
    ).length;

    return {
      totalPeers: processedPeers.length,
      activePeers,
      totalDownloadSpeed,
      totalUploadSpeed,
    };
  }, [processedPeers]);

  const columns: ColumnsType<ProcessedPeer> = [
    {
      title: '节点信息',
      dataIndex: 'ip',
      key: 'ip',
      width: '25%',
      render: (ip: string, record: ProcessedPeer) => (
        <PeerInfo>
          <PeerIcon>
            <UserOutlined />
          </PeerIcon>
          <div>
            <div>
              {ip}:{record.port}
            </div>
            {record.country && (
              <Typography.Text
                type="secondary"
                style={{ fontSize: FontSize.Small }}
              >
                {getCountryFlag(record.country)} {record.country}
              </Typography.Text>
            )}
          </div>
        </PeerInfo>
      ),
    },
    {
      title: '客户端',
      dataIndex: 'version',
      key: 'version',
      width: '20%',
      render: (version: string) => (
        <Typography.Text style={{ fontSize: FontSize.Small }}>
          {version || '-'}
        </Typography.Text>
      ),
    },
    {
      title: '进度',
      dataIndex: 'progress',
      key: 'progress',
      width: '15%',
      render: (progress: number) => (
        <Progress
          percent={Math.round(progress)}
          size="small"
          showInfo={false}
        />
      ),
    },
    {
      title: '下载速度',
      dataIndex: 'downloadSpeed',
      key: 'downloadSpeed',
      width: '15%',
      render: (speed: number) => (
        <SpeedInfo>
          <DownloadOutlined style={{ color: Color.TextColor }} />
          {formatBytes(speed)}/s
        </SpeedInfo>
      ),
    },
    {
      title: '上传速度',
      dataIndex: 'uploadSpeed',
      key: 'uploadSpeed',
      width: '15%',
      render: (speed: number) => (
        <SpeedInfo>
          <UploadOutlined style={{ color: Color.TextColor }} />
          {formatBytes(speed)}/s
        </SpeedInfo>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: '10%',
      render: (status: { color: string; text: string }) => (
        <Tag color={status.color} style={{ fontSize: FontSize.Small }}>
          {status.text}
        </Tag>
      ),
    },
  ];

  if (processedPeers.length === 0) {
    return (
      <div
        style={{
          textAlign: 'center',
          padding: '40px 0',
          color: Color.TextSecondary,
        }}
      >
        <GlobalOutlined style={{ fontSize: '48px', marginBottom: '16px' }} />
        <div>暂无对等节点信息</div>
      </div>
    );
  }

  return (
    <Container>
      <Table<ProcessedPeer>
        columns={columns}
        dataSource={processedPeers}
        pagination={false}
        scroll={{ y: 400 }}
        size="small"
      />

      <SummaryInfo>
        <div>
          <Typography.Text>
            总节点: {summary.totalPeers} | 活跃节点: {summary.activePeers}
          </Typography.Text>
        </div>
        <div style={{ display: 'flex', gap: '16px' }}>
          <SpeedInfo>
            <DownloadOutlined style={{ color: Color.TextColor }} />
            <Typography.Text type="secondary">
              总下载: {formatBytes(summary.totalDownloadSpeed)}/s
            </Typography.Text>
          </SpeedInfo>
          <SpeedInfo>
            <UploadOutlined style={{ color: Color.TextColor }} />
            <Typography.Text type="secondary">
              总上传: {formatBytes(summary.totalUploadSpeed)}/s
            </Typography.Text>
          </SpeedInfo>
        </div>
      </SummaryInfo>
    </Container>
  );
};
