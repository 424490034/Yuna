import React from 'react';
import { Tag } from 'antd';
import {
  PlayCircleOutlined,
  PauseCircleOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons';
import { Color } from '../../styles/Color';

interface TaskStatusProps {
  status: string;
  size?: 'small' | 'default';
}

const getStatusConfig = (status: string) => {
  switch (status) {
    case 'active':
      return {
        color: 'processing',
        icon: <PlayCircleOutlined />,
        text: '下载中',
        bgColor: Color.Success,
      };
    case 'waiting':
      return {
        color: 'default',
        icon: <ClockCircleOutlined />,
        text: '等待中',
        bgColor: Color.Warning,
      };
    case 'paused':
      return {
        color: 'warning',
        icon: <PauseCircleOutlined />,
        text: '已暂停',
        bgColor: Color.Warning,
      };
    case 'error':
      return {
        color: 'error',
        icon: <CloseCircleOutlined />,
        text: '错误',
        bgColor: Color.Error,
      };
    case 'complete':
      return {
        color: 'success',
        icon: <CheckCircleOutlined />,
        text: '已完成',
        bgColor: Color.Success,
      };
    case 'removed':
      return {
        color: 'default',
        icon: <ExclamationCircleOutlined />,
        text: '已移除',
        bgColor: Color.TextSecondary,
      };
    default:
      return {
        color: 'default',
        icon: <ExclamationCircleOutlined />,
        text: '未知',
        bgColor: Color.TextSecondary,
      };
  }
};

export const TaskStatus: React.FC<TaskStatusProps> = ({
  status,
  size = 'default',
}) => {
  const config = getStatusConfig(status);

  return (
    <Tag
      color={config.color}
      icon={config.icon}
      style={{
        fontSize: size === 'small' ? '12px' : '14px',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
      }}
    >
      {config.text}
    </Tag>
  );
};
