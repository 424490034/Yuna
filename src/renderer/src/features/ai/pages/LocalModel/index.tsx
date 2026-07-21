// info 本地模型管理页面
// info 展示本地 Embedding 和 OCR 模型的下载状态，支持下载/取消/删除/重试操作
// info 后端下载完成后自动更新状态并广播 IPC 事件，前端只做展示
import React, { useState, useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { Button, Tag, Progress, Card, message } from 'antd';
import {
  DownloadOutlined,
  DeleteOutlined,
  CloseCircleOutlined,
  CloudDownloadOutlined,
  InboxOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import {
  useLocalModelStatus,
  useLocalModelDownload,
  useLocalModelCancel,
  useLocalModelRemove,
} from '../../../../apis/aiRuntime/localModel';
import { IpcMainKey } from '../../../../consts/ipcRenderer';

const POLL_INTERVAL = 2000; // 2秒轮询间隔

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
`;

const Header = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 32px 16px;
  flex-shrink: 0;
`;

const TitleSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const Title = styled.h1`
  font-size: ${FontSize.XXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0;
  line-height: 1.3;
`;

const Subtitle = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

const ModelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 32px 24px;
  flex: 1;
  overflow-y: auto;
`;

const ModelCard = styled(Card)`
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

const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
`;

const ProgressInfo = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin-top: 4px;
  word-break: break-all;
`;

const UnsupportedNotice = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  ;background: ${Color.Warning}22;
  color: ${Color.Warning};
  font-size: ${FontSize.Small};
`;

// 模型种类配置
const MODEL_KINDS = [
  {
    kind: 'embedding' as const,
    name: '本地 Embedding 模型',
    description: 'Qwen3-Embedding-0.6B (ONNX)，用于知识库语义检索',
    size: '~614 MB',
    icon: <CloudDownloadOutlined />,
  },
  {
    kind: 'ocr' as const,
    name: '本地 OCR 模型',
    description: 'PaddleOCR PP-OCRv6，用于图片文字识别',
    size: '~132 MB',
    icon: <InboxOutlined />,
  },
];

// 状态标签映射
const STATUS_MAP: Record<string, { color: string; text: string }> = {
  not_downloaded: { color: 'default', text: '未下载' },
  downloading: { color: 'processing', text: '下载中' },
  ready: { color: 'success', text: '已就绪' },
  error: { color: 'error', text: '下载失败' },
  unsupported: { color: 'warning', text: '不支持' },
};

// 格式化字节数为可读字符串
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const LocalModelPage: React.FC = () => {
  const [modelStatuses, setModelStatuses] = useState<Record<string, string>>(
    {},
  );
  const [modelProgress, setModelProgress] = useState<Record<string, number>>(
    {},
  );
  // 进度的增强信息（已下载字节数、总字节数、当前文件名）
  const [modelProgressDetail, setModelProgressDetail] = useState<
    Record<string, { loaded?: number; total?: number; file?: string }>
  >({});
  const [downloadingKinds, setDownloadingKinds] = useState<Set<string>>(
    new Set(),
  );
  const pollTimers = useRef<Record<string, ReturnType<typeof setInterval>>>({});

  // 查询状态
  const [, queryStatus] = useLocalModelStatus();

  // 下载
  const [, downloadModel] = useLocalModelDownload();

  // 取消下载
  const [, cancelDownload] = useLocalModelCancel();

  // 删除
  const [, removeModel] = useLocalModelRemove();

  // IPC 监听实时进度（后端推送，权威状态来源）
  useEffect(() => {
    const unsubscribe = window.electron.ipcRenderer.on(
      IpcMainKey.LocalModelDownloadProgress,
      (payload: unknown) => {
        const data = payload as {
          model: string;
          status: string;
          percent: number;
          loaded?: number;
          total?: number;
          file?: string;
        };
        // 更新进度百分比
        setModelProgress((prev) => ({
          ...prev,
          [data.model]: data.percent,
        }));
        // 更新进度详情（字节数、文件名）
        if (data.loaded != null || data.total != null || data.file != null) {
          setModelProgressDetail((prev) => ({
            ...prev,
            [data.model]: {
              loaded: data.loaded,
              total: data.total,
              file: data.file,
            },
          }));
        }
        // 如果状态不再是 downloading，更新状态并停止轮询
        if (data.status !== 'downloading') {
          setModelStatuses((prev) => ({
            ...prev,
            [data.model]: data.status,
          }));
          stopPolling(data.model);
          setDownloadingKinds((prev) => {
            const next = new Set(prev);
            next.delete(data.model);
            return next;
          });
        }
      },
    );
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 停止轮询
  const stopPolling = useCallback((kind: string) => {
    if (pollTimers.current[kind]) {
      clearInterval(pollTimers.current[kind]);
      delete pollTimers.current[kind];
    }
  }, []);

  // 轮询状态（作为 IPC 的回退检测）
  const startPolling = useCallback(
    (kind: string) => {
      stopPolling(kind);
      pollTimers.current[kind] = setInterval(async () => {
        try {
          const result = await queryStatus({ data: { kind } });
          const status = result.data?.status ?? '';
          const progress = result.data?.progress ?? 0;
          setModelStatuses((prev) => ({ ...prev, [kind]: status }));
          if (progress > 0) {
            setModelProgress((prev) => ({ ...prev, [kind]: progress }));
          }
          if (status !== 'downloading') {
            stopPolling(kind);
            setDownloadingKinds((prev) => {
              const next = new Set(prev);
              next.delete(kind);
              return next;
            });
          }
        } catch {
          stopPolling(kind);
          setDownloadingKinds((prev) => {
            const next = new Set(prev);
            next.delete(kind);
            return next;
          });
        }
      }, POLL_INTERVAL);
    },
    [queryStatus, stopPolling],
  );

  // 清理轮询
  useEffect(() => {
    const timers = pollTimers.current;
    return () => {
      Object.values(timers).forEach(clearInterval);
    };
  }, []);

  // 初始化时自动查询状态（串行执行，避免 axios-hooks 取消前一个请求）
  useEffect(() => {
    const init = async () => {
      for (const model of MODEL_KINDS) {
        try {
          await refreshStatus(model.kind);
        } catch {
          // 忽略初始化时的错误，轮询机制会后续补上
        }
      }
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 刷新状态（含进度），如果仍在下载中则启动轮询
  const refreshStatus = useCallback(
    async (kind: string) => {
      try {
        const result = await queryStatus({ data: { kind } });
        const status = result.data?.status ?? '';
        const progress = result.data?.progress ?? 0;
        setModelStatuses((prev) => ({
          ...prev,
          [kind]: status,
        }));
        if (result.data?.progress != null) {
          setModelProgress((prev) => ({
            ...prev,
            [kind]: result.data!.progress!,
          }));
        }
        if (status === 'downloading') {
          setDownloadingKinds((prev) => new Set(prev).add(kind));
          startPolling(kind);
        } else if (progress > 0) {
          setModelProgress((prev) => ({
            ...prev,
            [kind]: progress,
          }));
        }
      } catch (error: unknown) {
        // CanceledError 是 axios-hooks 取消前一个请求的正常行为，静默忽略
        const err = error as { code?: string; name?: string };
        if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') {
          return;
        }
        // 其他错误正常抛出，由调用方处理
        throw error;
      }
    },
    [queryStatus, startPolling],
  );

  // 下载（非阻塞，后台下载，进度通过 IPC 实时推送）
  const handleDownload = useCallback(
    async (kind: string) => {
      setDownloadingKinds((prev) => new Set(prev).add(kind));
      setModelStatuses((prev) => ({ ...prev, [kind]: 'downloading' }));
      setModelProgress((prev) => ({ ...prev, [kind]: 0 }));
      setModelProgressDetail((prev) => ({ ...prev, [kind]: {} }));
      // 启动轮询作为状态回退检测
      startPolling(kind);
      try {
        await downloadModel({ data: { kind } });
      } catch {
        // 后台下载，HTTP 请求等非阻塞，忽略预期内的错误
      }
    },
    [downloadModel, startPolling],
  );

  // 取消
  const handleCancel = useCallback(
    async (kind: string) => {
      stopPolling(kind);
      await cancelDownload({ data: { kind } });
      await refreshStatus(kind);
    },
    [cancelDownload, refreshStatus, stopPolling],
  );

  // 删除（含引用保护检查）
  const handleRemove = useCallback(
    async (kind: string) => {
      const result = await removeModel({ data: { kind } });
      const removed = result.data?.removed ?? true;
      if (!removed) {
        message.warning('该模型正在被知识库引用，无法删除');
        // 刷新状态以恢复显示
        await refreshStatus(kind);
        return;
      }
      await refreshStatus(kind);
    },
    [removeModel, refreshStatus],
  );

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>本地模型管理</Title>
          <Subtitle>管理本地 Embedding 和 OCR 模型，首次使用需下载</Subtitle>
        </TitleSection>
      </Header>

      <ModelList>
        {MODEL_KINDS.map((model) => {
          const status = modelStatuses[model.kind] ?? 'not_downloaded';
          const statusInfo = STATUS_MAP[status] ?? STATUS_MAP.not_downloaded;
          const isDownloading =
            status === 'downloading' || downloadingKinds.has(model.kind);
          const progress = modelProgress[model.kind] ?? 0;
          const detail = modelProgressDetail[model.kind];
          const isUnsupported = status === 'unsupported';

          // 构建进度详情文本
          let detailText = '';
          if (detail) {
            const parts: string[] = [];
            if (detail.loaded != null && detail.total != null) {
              parts.push(`${formatBytes(detail.loaded)} / ${formatBytes(detail.total)}`);
            } else if (detail.loaded != null) {
              parts.push(formatBytes(detail.loaded));
            }
            if (detail.file) {
              parts.push(detail.file);
            }
            detailText = parts.join(' · ');
          }

          return (
            <ModelCard key={model.kind}>
              <ModelHeader>
                <ModelName>
                  {model.icon} {model.name}
                </ModelName>
                <ModelMeta>
                  <span>{model.size}</span>
                  <Tag color={statusInfo.color}>{statusInfo.text}</Tag>
                </ModelMeta>
              </ModelHeader>
              <p
                style={{
                  color: Color.TextSecondary,
                  fontSize: FontSize.Small,
                  margin: 0,
                }}
              >
                {model.description}
              </p>

              {/* 进度条 */}
              {isDownloading && (
                <div style={{ marginTop: 12 }}>
                  <Progress percent={progress} status="active" />
                  {detailText && <ProgressInfo>{detailText}</ProgressInfo>}
                </div>
              )}

              {/* unsupported 提示 */}
              {isUnsupported && (
                <UnsupportedNotice>
                  <WarningOutlined />
                  <span>当前平台（Intel Mac）不支持运行本地模型</span>
                </UnsupportedNotice>
              )}

              {/* 操作按钮 */}
              <ActionRow>
                {status === 'not_downloaded' && !isUnsupported && (
                  <Button
                    type="primary"
                    icon={<DownloadOutlined />}
                    onClick={() => handleDownload(model.kind)}
                  >
                    下载
                  </Button>
                )}
                {isDownloading && (
                  <Button
                    danger
                    icon={<CloseCircleOutlined />}
                    onClick={() => handleCancel(model.kind)}
                  >
                    取消
                  </Button>
                )}
                {status === 'ready' && (
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => handleRemove(model.kind)}
                  >
                    删除
                  </Button>
                )}
                {status === 'error' && (
                  <Button
                    icon={<DownloadOutlined />}
                    onClick={() => handleDownload(model.kind)}
                  >
                    重试
                  </Button>
                )}
              </ActionRow>
            </ModelCard>
          );
        })}
      </ModelList>
    </Wrapper>
  );
};

export default LocalModelPage;