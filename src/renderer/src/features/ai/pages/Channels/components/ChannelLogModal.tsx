/**
 * 渠道日志查看弹窗
 * 展示渠道运行日志，支持自动刷新
 */
import { Modal, Spin, Typography } from 'antd';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';

/* 日志条目 */
interface LogEntry {
  timestamp: number;
  level: string;
  message: string;
}

/* 日志弹窗属性 */
interface ChannelLogModalProps {
  open: boolean;
  channelType: string;
  accountId: string;
  onClose: () => void;
}

/* 日志查询参数 */
interface LogQueryParams {
  channelType: string;
  accountId: string;
}

/* 日志查询响应 */
interface LogsResponse {
  success: boolean;
  logs?: LogEntry[];
  error?: string;
}

/* 日志级别颜色映射 */
const LEVEL_COLORS: Record<string, string> = {
  error: '#ff4d4f',
  warn: '#faad14',
  info: '#1890ff',
  debug: '#999',
};

/**
 * 渠道日志查看弹窗
 * 从后端获取渠道运行日志并展示
 */
export function ChannelLogModal({ open, channelType, accountId, onClose }: ChannelLogModalProps) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const [logRes, fetchLogs] = useRequest<LogsResponse, LogQueryParams>({
    url: NodeIPCServerUrl.ChannelsLogs,
    method: 'post',
  }, { manual: true });

  const loading = logRes.loading;

  /* 加载日志 */
  const loadLogs = useCallback(() => {
    void fetchLogs({ data: { channelType, accountId } });
  }, [channelType, accountId, fetchLogs]);

  useEffect(() => {
    if (open) {
      loadLogs();
    }
  }, [open, loadLogs]);

  /* 更新日志数据 */
  useEffect(() => {
    if (logRes.data?.logs) {
      setLogs(logRes.data.logs);
    }
  }, [logRes.data]);

  /* 自动滚动到底部 */
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [logs]);

  /* 格式化时间 */
  const formatTime = (timestamp: number): string => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString();
  };

  return (
    <Modal
      title="渠道日志"
      open={open}
      onCancel={onClose}
      footer={null}
      width={700}
      destroyOnHidden
      getContainer={() => getAiWindowContainer()}
    >
      <div
        ref={containerRef}
        style={{
          maxHeight: 400,
          overflowY: 'auto',
          fontFamily: 'monospace',
          fontSize: 12,
          background: '#f5f5f5',
          borderRadius: 8,
          padding: 12,
        }}
      >
        {loading ? (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <Spin />
          </div>
        ) : logs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <Typography.Text type="secondary">暂无日志</Typography.Text>
          </div>
        ) : (
          logs.map((log, i) => (
            <div
              key={i}
              style={{
                padding: '2px 0',
                borderBottom: '1px solid #e8e8e8',
                lineHeight: 1.6,
              }}
            >
              <span style={{ color: '#999', marginRight: 8 }}>
                [{formatTime(log.timestamp)}]
              </span>
              <span
                style={{
                  color: LEVEL_COLORS[log.level] || '#999',
                  marginRight: 8,
                  fontWeight: log.level === 'error' ? 600 : 400,
                }}
              >
                [{log.level.toUpperCase()}]
              </span>
              <span>{log.message}</span>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}