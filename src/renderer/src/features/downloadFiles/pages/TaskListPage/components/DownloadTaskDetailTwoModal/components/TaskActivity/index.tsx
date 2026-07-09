import React, { useMemo } from 'react';
import { Card, Row, Col, Statistic, Progress, Typography } from 'antd';
import {
  DownloadOutlined,
  UploadOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  TeamOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';
import { type TaskStatus } from '../../../../../../../../apis/aria2/query';
import { type PeerInfo } from '../../../../../../../../apis/aria2/query';

interface TaskActivityProps {
  task?: TaskStatus;
  peers?: PeerInfo[];
}

const Container = styled.div`
  .ant-card {
    margin-bottom: 16px;
    border-radius: 8px;
  }

  .ant-card-head-title {
    font-weight: ${FontWeight.Medium};
  }

  .ant-statistic-title {
    font-size: ${FontSize.Small};
    color: ${Color.TextSecondary};
  }

  .ant-statistic-content {
    font-size: ${FontSize.Large};
  }
`;

const ProgressCard = styled(Card)`
  .progress-container {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .progress-info {
    flex: 1;
  }

  .progress-percentage {
    font-size: ${FontSize.Large};
    font-weight: ${FontWeight.Bold};
    color: ${Color.Primary};
  }
`;

const SpeedCard = styled(Card)`
  .speed-item {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;

    &:last-child {
      margin-bottom: 0;
    }
  }

  .speed-icon {
    font-size: 18px;
  }

  .speed-value {
    font-size: ${FontSize.Medium};
    font-weight: ${FontWeight.Medium};
  }
`;

const InfoGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
  margin-top: 16px;
`;

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const formatDuration = (seconds: number): string => {
  if (seconds === 0) return '-';

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  if (hours > 0) {
    return `${hours}时${minutes}分${secs}秒`;
  }
  if (minutes > 0) {
    return `${minutes}分${secs}秒`;
  }
  return `${secs}秒`;
};

const calculateETA = (
  totalLength: number,
  completedLength: number,
  downloadSpeed: number,
): string => {
  if (downloadSpeed === 0 || completedLength >= totalLength) return '-';

  const remainingBytes = totalLength - completedLength;
  const etaSeconds = Math.floor(remainingBytes / downloadSpeed);

  return formatDuration(etaSeconds);
};

export const TaskActivity: React.FC<TaskActivityProps> = ({
  task,
  peers = [],
}) => {
  const activityData = useMemo(() => {
    if (!task) return null;

    const totalLength = parseInt(task.totalLength || '0');
    const completedLength = parseInt(task.completedLength || '0');
    const downloadSpeed = parseInt(task.downloadSpeed || '0');
    const uploadSpeed = parseInt(task.uploadSpeed || '0');
    const uploadLength = parseInt(task.uploadLength || '0');

    const progress =
      totalLength > 0 ? (completedLength / totalLength) * 100 : 0;
    const eta = calculateETA(totalLength, completedLength, downloadSpeed);

    // 计算连接数
    const connections = parseInt(task.connections || '0');
    const activePeers = peers.filter(
      (peer) =>
        parseInt(peer.downloadSpeed || '0') > 0 ||
        parseInt(peer.uploadSpeed || '0') > 0,
    ).length;

    return {
      totalLength,
      completedLength,
      downloadSpeed,
      uploadSpeed,
      uploadLength,
      progress,
      eta,
      connections,
      activePeers,
      totalPeers: peers.length,
    };
  }, [task, peers]);

  if (!activityData) {
    return <div>加载中...</div>;
  }

  return (
    <Container>
      {/* 进度信息 */}
      <ProgressCard title="下载进度">
        <div className="progress-container">
          <div className="progress-info">
            <Progress
              percent={Math.round(activityData.progress)}
              status={activityData.progress === 100 ? 'success' : 'active'}
              strokeWidth={8}
            />
            <div
              style={{
                marginTop: '8px',
                display: 'flex',
                justifyContent: 'space-between',
              }}
            >
              <Typography.Text type="secondary">
                {formatBytes(activityData.completedLength)} /{' '}
                {formatBytes(activityData.totalLength)}
              </Typography.Text>
              <Typography.Text type="secondary">
                剩余:{' '}
                {formatBytes(
                  activityData.totalLength - activityData.completedLength,
                )}
              </Typography.Text>
            </div>
          </div>
        </div>
      </ProgressCard>

      <Row gutter={16}>
        {/* 速度信息 */}
        <Col xs={24} md={12}>
          <SpeedCard title="传输速度">
            <div className="speed-item">
              <DownloadOutlined
                className="speed-icon"
                style={{ color: Color.GreenOne }}
              />
              <div>
                <div className="speed-value">
                  {formatBytes(activityData.downloadSpeed)}/s
                </div>
                <Typography.Text
                  type="secondary"
                  style={{ fontSize: FontSize.Small }}
                >
                  下载速度
                </Typography.Text>
              </div>
            </div>
            <div className="speed-item">
              <UploadOutlined
                className="speed-icon"
                style={{ color: Color.MaxIcon }}
              />
              <div>
                <div className="speed-value">
                  {formatBytes(activityData.uploadSpeed)}/s
                </div>
                <Typography.Text
                  type="secondary"
                  style={{ fontSize: FontSize.Small }}
                >
                  上传速度
                </Typography.Text>
              </div>
            </div>
          </SpeedCard>
        </Col>

        {/* 时间信息 */}
        <Col xs={24} md={12}>
          <Card title="时间信息">
            <Row gutter={16}>
              <Col span={24}>
                <Statistic
                  title="预计剩余时间"
                  value={activityData.eta}
                  prefix={<ClockCircleOutlined />}
                />
              </Col>
            </Row>
          </Card>
        </Col>
      </Row>

      {/* 详细统计 */}
      <Card title="详细统计">
        <InfoGrid>
          <Statistic
            title="总上传量"
            value={formatBytes(activityData.uploadLength)}
            prefix={<UploadOutlined style={{ color: Color.MaxIcon }} />}
          />
          <Statistic
            title="连接数"
            value={activityData.connections}
            prefix={<LinkOutlined style={{ color: Color.ActionsColor }} />}
          />
          <Statistic
            title="活跃节点"
            value={`${activityData.activePeers} / ${activityData.totalPeers}`}
            prefix={<TeamOutlined style={{ color: Color.Primary }} />}
          />
          <Statistic
            title="分享率"
            value={
              activityData.completedLength > 0
                ? (
                    activityData.uploadLength / activityData.completedLength
                  ).toFixed(2)
                : '0.00'
            }
            prefix={<DatabaseOutlined style={{ color: Color.GreenOne }} />}
          />
        </InfoGrid>
      </Card>
    </Container>
  );
};
