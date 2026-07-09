import React, { useMemo } from 'react';
import { Table, Tag, Typography, Button } from 'antd';
import {
  LinkOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  CloseCircleOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';
import { TaskStatus } from '../../../../../../../../apis/aria2/query';
import type { ColumnsType } from 'antd/es/table';

interface TrackerInfo {
  tier: number;
  url: string;
  status: 'working' | 'error' | 'timeout' | 'unknown';
  seeders?: number;
  leechers?: number;
  lastAnnounce?: string;
}

// 为表格数据提供严格的类型定义，包含派生字段
type ProcessedTracker = TrackerInfo & {
  key: string;
  domain: string;
  status: {
    icon: React.ReactNode;
    color: 'success' | 'error' | 'warning' | 'default';
    text: string;
  };
};

interface TaskTrackersProps {
  task?: TaskStatus;
  onRefreshTracker?: (uri: string) => void;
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

const TrackerInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const TrackerIcon = styled.span`
  color: ${Color.TextSecondary};
`;

const TrackerUrl = styled.div`
  word-break: break-all;
  max-width: 300px;
`;

const StatusInfo = styled.div`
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

const formatDate = (timestamp?: string): string => {
  if (!timestamp || timestamp === '0') return '-';
  const date = new Date(parseInt(timestamp) * 1000);
  return date.toLocaleString();
};

const getTrackerStatus = (
  tracker: TrackerInfo,
): {
  icon: React.ReactNode;
  color: string;
  text: string;
} => {
  // 根据tracker的状态返回相应的图标和颜色
  if (
    tracker.status === 'working' ||
    (tracker.seeders !== undefined && tracker.seeders > 0)
  ) {
    return {
      icon: <CheckCircleOutlined />,
      color: 'success',
      text: '正常',
    };
  }

  if (tracker.status === 'error') {
    return {
      icon: <CloseCircleOutlined />,
      color: 'error',
      text: '错误',
    };
  }

  if (tracker.status === 'timeout') {
    return {
      icon: <ExclamationCircleOutlined />,
      color: 'warning',
      text: '超时',
    };
  }

  return {
    icon: <ExclamationCircleOutlined />,
    color: 'default',
    text: '未知',
  };
};

const getTrackerDomain = (uri: string): string => {
  try {
    const url = new URL(uri);
    return url.hostname;
  } catch {
    return uri;
  }
};

export const TaskTrackers: React.FC<TaskTrackersProps> = ({
  task,
  onRefreshTracker,
}) => {
  // 从task.bittorrent.announceList获取tracker数据
  const trackers: TrackerInfo[] = useMemo(() => {
    if (!task?.bittorrent?.announceList) {
      return [];
    }

    // 将announceList转换为tracker信息
    return task.bittorrent.announceList.flatMap(
      (tierList: string[], tierIndex: number) =>
        tierList.map((url: string) => ({
          tier: tierIndex,
          url,
          status: 'unknown' as const,
          seeders: parseInt(task.numSeeders || '0'),
          leechers: parseInt(task.connections || '0'), // 使用connections作为leechers的近似值
          lastAnnounce: '',
        })),
    );
  }, [task]);

  const processedTrackers: ProcessedTracker[] = useMemo(() => {
    return trackers.map((tracker, index) => {
      const status = getTrackerStatus(tracker);
      const domain = getTrackerDomain(tracker.url);

      return {
        ...tracker,
        key: `${tracker.tier}-${index}`,
        status,
        domain,
      } as ProcessedTracker;
    });
  }, [trackers]);

  const summary = useMemo(() => {
    const workingTrackers = processedTrackers.filter(
      (t) => t.status.color === 'success',
    ).length;
    const totalSeeders = processedTrackers.reduce(
      (sum, t) => sum + (t.seeders || 0),
      0,
    );
    const totalLeechers = processedTrackers.reduce(
      (sum, t) => sum + (t.leechers || 0),
      0,
    );

    return {
      total: processedTrackers.length,
      working: workingTrackers,
      totalSeeders,
      totalLeechers,
    };
  }, [processedTrackers]);

  const columns: ColumnsType<ProcessedTracker> = [
    {
      title: 'Tier',
      dataIndex: 'tier',
      key: 'tier',
      width: '8%',
      render: (tier: number) => <Tag color="blue">{tier}</Tag>,
    },
    {
      title: 'Tracker地址',
      dataIndex: 'url',
      key: 'url',
      width: '35%',
      render: (url: string, record: ProcessedTracker) => (
        <TrackerInfo>
          <TrackerIcon>
            <LinkOutlined />
          </TrackerIcon>
          <TrackerUrl>
            <div style={{ fontWeight: FontWeight.Medium }}>{record.domain}</div>
            <Typography.Text
              type="secondary"
              style={{ fontSize: FontSize.Small }}
              title={url}
            >
              {url}
            </Typography.Text>
          </TrackerUrl>
        </TrackerInfo>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: '12%',
      render: (status: {
        icon: React.ReactNode;
        color: string;
        text: string;
      }) => (
        <StatusInfo>
          <span
            style={{
              color:
                status.color === 'success'
                  ? Color.Primary
                  : status.color === 'error'
                    ? Color.Error
                    : status.color === 'warning'
                      ? Color.TextColor
                      : Color.TextSecondary,
            }}
          >
            {status.icon}
          </span>
          <Tag color={status.color}>{status.text}</Tag>
        </StatusInfo>
      ),
    },
    {
      title: '做种者',
      dataIndex: 'seeders',
      key: 'seeders',
      width: '10%',
      render: (seeders: number) => seeders || '-',
    },
    {
      title: '下载者',
      dataIndex: 'leechers',
      key: 'leechers',
      width: '10%',
      render: (leechers: number) => leechers || '-',
    },
    {
      title: '最后通告',
      dataIndex: 'lastAnnounce',
      key: 'lastAnnounce',
      width: '15%',
      render: (time: string) => (
        <Typography.Text style={{ fontSize: FontSize.Small }}>
          {formatDate(time)}
        </Typography.Text>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: '10%',
      render: (_, record: ProcessedTracker) => (
        <Button
          type="text"
          size="small"
          icon={<ReloadOutlined />}
          onClick={() => onRefreshTracker?.(record.url)}
          title="刷新Tracker"
        />
      ),
    },
  ];

  if (processedTrackers.length === 0) {
    return (
      <div
        style={{
          textAlign: 'center',
          padding: '40px 0',
          color: Color.TextSecondary,
        }}
      >
        <LinkOutlined style={{ fontSize: '48px', marginBottom: '16px' }} />
        <div>暂无Tracker信息</div>
      </div>
    );
  }

  return (
    <Container>
      <Table<ProcessedTracker>
        columns={columns}
        dataSource={processedTrackers}
        pagination={false}
        scroll={{ y: 400 }}
        size="small"
      />

      <SummaryInfo>
        <div>
          <Typography.Text>
            总Tracker: {summary.total} | 正常工作: {summary.working}
          </Typography.Text>
        </div>
        <div style={{ display: 'flex', gap: '16px' }}>
          <Typography.Text type="secondary">
            做种者: {summary.totalSeeders}
          </Typography.Text>
          <Typography.Text type="secondary">
            下载者: {summary.totalLeechers}
          </Typography.Text>
        </div>
      </SummaryInfo>
    </Container>
  );
};
