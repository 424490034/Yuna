import React, { useMemo } from 'react';
import { Row, Col, Card, Input, Button, Typography } from 'antd';
import {
  CopyOutlined,
  FolderOpenOutlined,
  InfoCircleOutlined,
  DownloadOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';
import { TaskStatus } from '../../../../../../../../components/TaskStatus';
import { type TaskStatus as TaskStatusType } from '../../../../../../../../apis/aria2/query';
import { useProjectOpenExplorer } from '../../../../../../../../apis/basicsOrder';
import { useMessage } from '../../../../../../../../hooks/useMessage';

interface TaskGeneralProps {
  task?: TaskStatusType;
}

const Container = styled.div`
  padding: 0;
`;

const StyledCard = styled(Card)`
  margin-bottom: 16px;
  border-radius: 8px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
  border: 1px solid ${Color.BorderPrimary};

  .ant-card-head {
    border-bottom: 1px solid ${Color.BorderPrimary};
    background: ${Color.BackgroundSecondary};

    .ant-card-head-title {
      font-weight: ${FontWeight.Medium};
      color: ${Color.TextPrimary};
      font-size: ${FontSize.Medium};
    }
  }

  .ant-card-body {
    padding: 20px;
  }
`;

const InfoItem = styled.div`
  margin-bottom: 16px;

  &:last-child {
    margin-bottom: 0;
  }
`;

const InfoLabel = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin-bottom: 4px;
  font-weight: ${FontWeight.Medium};
`;

const InfoValue = styled.div`
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Medium};
  word-break: break-all;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 24px;
`;

const StatCard = styled(Card)`
  text-align: center;
  border-radius: 8px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
  border: 1px solid ${Color.BorderPrimary};

  .ant-card-body {
    padding: 16px;
  }
`;

const StatValue = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextPrimary};
  margin-bottom: 4px;
`;

const StatLabel = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const CopyButton = styled(Button)`
  padding: 0;
  border: none;
  background: none;
  box-shadow: none;
  color: ${Color.Primary};

  &:hover {
    color: ${Color.Primary};
    background: rgba(44, 104, 255, 0.1);
  }
`;

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const formatDate = (timestamp: string): string => {
  if (!timestamp) return '';
  const date = new Date(parseInt(timestamp) * 1000);
  return date.toLocaleString();
};

const getTaskName = (task?: TaskStatusType): string => {
  if (!task) return '';

  // 如果是BT任务，使用bittorrent.info.name
  if (task.bittorrent?.info?.name) {
    return task.bittorrent.info.name;
  }

  // 否则从files中获取第一个文件的路径作为名称
  if (task.files && task.files.length > 0) {
    const path = task.files[0].path;
    return path.split('/').pop() || path.split('\\').pop() || path;
  }

  return task.gid || '';
};

const getTaskDir = (task?: TaskStatusType): string => {
  if (!task) return '';
  return task.dir || '';
};

export const TaskGeneral: React.FC<TaskGeneralProps> = ({ task }) => {
  const { success } = useMessage();
  const taskName = useMemo(() => getTaskName(task), [task]);
  const taskDir = useMemo(() => getTaskDir(task), [task]);
  const isBT = useMemo(() => task?.bittorrent !== undefined, [task]);
  const [, openExplorer] = useProjectOpenExplorer();
  const handleCopyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      success('复制成功');
    });
  };
  const handleOpenFolder = async (path: string) => {
    await openExplorer({
      data: {
        projectLocalPath: path,
        isSelect: true,
      },
    });
  };

  if (!task) {
    return <div>加载中...</div>;
  }

  return (
    <Container>
      <Row gutter={[16, 16]}>
        {/* 统计卡片区域 */}
        <Col span={24}>
          <Row gutter={[12, 12]}>
            <Col xs={12} sm={6}>
              <StatCard>
                <StatValue>
                  {formatBytes(parseInt(task.totalLength || '0'))}
                </StatValue>
                <StatLabel>
                  <DownloadOutlined style={{ marginRight: 4 }} />
                  文件大小
                </StatLabel>
              </StatCard>
            </Col>
            <Col xs={12} sm={6}>
              <StatCard>
                <StatValue>
                  {formatBytes(parseInt(task.completedLength || '0'))}
                </StatValue>
                <StatLabel>
                  <InfoCircleOutlined style={{ marginRight: 4 }} />
                  已完成
                </StatLabel>
              </StatCard>
            </Col>
            <Col xs={12} sm={6}>
              <StatCard>
                <StatValue>
                  {formatBytes(parseInt(task.downloadSpeed || '0'))}/s
                </StatValue>
                <StatLabel>
                  <DownloadOutlined style={{ marginRight: 4 }} />
                  下载速度
                </StatLabel>
              </StatCard>
            </Col>
            <Col xs={12} sm={6}>
              <StatCard>
                <StatValue>
                  {formatBytes(parseInt(task.uploadSpeed || '0'))}/s
                </StatValue>
                <StatLabel>
                  <UploadOutlined style={{ marginRight: 4 }} />
                  上传速度
                </StatLabel>
              </StatCard>
            </Col>
          </Row>
        </Col>

        {/* 基本信息卡片 */}
        <Col xs={24} lg={12}>
          <StyledCard title="基本信息" size="small">
            <InfoItem>
              <InfoLabel>任务GID</InfoLabel>
              <InfoValue>
                {task.gid}
                <CopyButton
                  type="text"
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => handleCopyToClipboard(task.gid)}
                />
              </InfoValue>
            </InfoItem>

            <InfoItem>
              <InfoLabel>任务名称</InfoLabel>
              <InfoValue>{taskName}</InfoValue>
            </InfoItem>

            <InfoItem>
              <InfoLabel>任务状态</InfoLabel>
              <InfoValue>
                <TaskStatus status={task.status} />
              </InfoValue>
            </InfoItem>

            {task.errorCode && task.errorCode !== '0' && (
              <InfoItem>
                <InfoLabel>错误信息</InfoLabel>
                <InfoValue style={{ color: Color.Error }}>
                  {task.errorCode} {task.errorMessage}
                </InfoValue>
              </InfoItem>
            )}
          </StyledCard>
        </Col>

        {/* 文件信息卡片 */}
        <Col xs={24} lg={12}>
          <StyledCard title="文件信息" size="small">
            <InfoItem>
              <InfoLabel>保存目录</InfoLabel>
              <InfoValue>
                <Input
                  value={taskDir}
                  readOnly
                  size="small"
                  style={{ flex: 1 }}
                  addonAfter={
                    <Button
                      type="text"
                      size="small"
                      icon={<FolderOpenOutlined />}
                      onClick={() => handleOpenFolder(taskDir)}
                    />
                  }
                />
              </InfoValue>
            </InfoItem>
          </StyledCard>
        </Col>

        {/* BitTorrent 信息卡片 */}
        {isBT && (
          <Col span={24}>
            <StyledCard title="BitTorrent 信息" size="small">
              <Row gutter={[16, 0]}>
                <Col xs={24} md={12}>
                  <InfoItem>
                    <InfoLabel>信息哈希</InfoLabel>
                    <InfoValue>
                      <Typography.Text
                        copyable={{
                          text: task.infoHash || '',
                          icon: <CopyOutlined />,
                        }}
                        style={{
                          wordBreak: 'break-all',
                          fontSize: FontSize.Small,
                          color: Color.TextPrimary,
                        }}
                      >
                        {task.infoHash}
                      </Typography.Text>
                    </InfoValue>
                  </InfoItem>

                  {task.pieceLength && (
                    <InfoItem>
                      <InfoLabel>分片大小</InfoLabel>
                      <InfoValue>
                        {formatBytes(parseInt(task.pieceLength))}
                      </InfoValue>
                    </InfoItem>
                  )}

                  {task.numPieces && (
                    <InfoItem>
                      <InfoLabel>分片数量</InfoLabel>
                      <InfoValue>{task.numPieces}</InfoValue>
                    </InfoItem>
                  )}
                </Col>

                <Col xs={24} md={12}>
                  {task.bittorrent?.creationDate && (
                    <InfoItem>
                      <InfoLabel>创建时间</InfoLabel>
                      <InfoValue>
                        {formatDate(`${task.bittorrent.creationDate}`)}
                      </InfoValue>
                    </InfoItem>
                  )}

                  {task.bittorrent?.comment && (
                    <InfoItem>
                      <InfoLabel>备注</InfoLabel>
                      <InfoValue>{task.bittorrent.comment}</InfoValue>
                    </InfoItem>
                  )}
                </Col>
              </Row>
            </StyledCard>
          </Col>
        )}
      </Row>
    </Container>
  );
};
