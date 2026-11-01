// info 本地模型卡片
// info 复用状态标签、进度条与操作按钮，语音卡片通过 extra 注入选择控件
import React from 'react';
import styled from 'styled-components';
import { Button, Card, Progress, Tag } from 'antd';
import {
  CloseCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  ReloadOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type {
  LocalModelCardConfig,
  LocalModelProgressDetail,
  LocalModelStatusInfo,
} from '../types';

const StyledCard = styled(Card)`
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
`;

const ModelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
`;

const ModelName = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

const ModelMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const Description = styled.p`
  margin: 0;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

const ProgressArea = styled.div`
  margin-top: 12px;
`;

const ProgressInfo = styled.div`
  margin-top: 4px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  word-break: break-all;
`;

const UnsupportedNotice = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  background: ${Color.Warning}22;
  color: ${Color.Warning};
  font-size: ${FontSize.Small};
`;

const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
`;

// info 字节数格式化
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// info 组装进度详情文案
function buildDetailText(detail?: LocalModelProgressDetail): string {
  if (!detail) return '';
  const parts: string[] = [];
  if (detail.loaded != null && detail.total != null) {
    parts.push(`${formatBytes(detail.loaded)} / ${formatBytes(detail.total)}`);
  } else if (detail.loaded != null) {
    parts.push(formatBytes(detail.loaded));
  }
  if (detail.file) parts.push(detail.file);
  return parts.join(' · ');
}

/** 模型卡片属性 */
interface ModelCardProps {
  /** 卡片配置 */
  config: LocalModelCardConfig;
  /** 状态标识 */
  status: string;
  /** 状态标签 */
  statusInfo: LocalModelStatusInfo;
  /** 进度百分比 */
  progress: number;
  /** 进度详情 */
  detail?: LocalModelProgressDetail;
  /** 是否下载中 */
  isDownloading: boolean;
  /** 选择控件等扩展内容 */
  extra?: React.ReactNode;
  /** 下载 */
  onDownload: () => void;
  /** 取消 */
  onCancel: () => void;
  /** 删除 */
  onRemove: () => void;
  /** 手动重置（中断下载并清理残留） */
  onReset: () => void;
}

export const ModelCard: React.FC<ModelCardProps> = ({
  config,
  status,
  statusInfo,
  progress,
  detail,
  isDownloading,
  extra,
  onDownload,
  onCancel,
  onRemove,
  onReset,
}) => {
  const isUnsupported = status === 'unsupported';
  const detailText = buildDetailText(detail);

  return (
    <StyledCard>
      <ModelHeader>
        <ModelName>
          {config.icon} {config.name}
        </ModelName>
        <ModelMeta>
          <span>{config.size}</span>
          <Tag color={statusInfo.color}>{statusInfo.text}</Tag>
        </ModelMeta>
      </ModelHeader>

      <Description>{config.description}</Description>

      {extra}

      {isDownloading && (
        <ProgressArea>
          <Progress percent={progress} status="active" />
          {detailText && <ProgressInfo>{detailText}</ProgressInfo>}
        </ProgressArea>
      )}

      {isUnsupported && (
        <UnsupportedNotice>
          <WarningOutlined />
          <span>当前平台（Intel Mac）不支持运行本地模型</span>
        </UnsupportedNotice>
      )}

      <ActionRow>
        {status === 'not_downloaded' && !isUnsupported && (
          <Button type="primary" icon={<DownloadOutlined />} onClick={onDownload}>
            下载
          </Button>
        )}
        {isDownloading && (
          <Button danger icon={<CloseCircleOutlined />} onClick={onCancel}>
            取消
          </Button>
        )}
        {status === 'ready' && (
          <Button danger icon={<DeleteOutlined />} onClick={onRemove}>
            删除
          </Button>
        )}
        {status === 'error' && (
          <Button icon={<DownloadOutlined />} onClick={onDownload}>
            重试
          </Button>
        )}
        {!isUnsupported && (
          <Button icon={<ReloadOutlined />} onClick={onReset}>
            重置
          </Button>
        )}
      </ActionRow>
    </StyledCard>
  );
};
