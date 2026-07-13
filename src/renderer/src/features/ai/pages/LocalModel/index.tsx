// info 本地模型管理页面
// info 展示本地 Embedding 和 OCR 模型的下载状态，支持下载/取消/删除操作
// info 下载期间轮询状态以显示真实进度
import React, { useState, useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { Button, Tag, Progress, Card } from 'antd';
import { DownloadOutlined, DeleteOutlined, CloseCircleOutlined, CloudDownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useRequest } from '../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../consts/request';
import {
  useLocalModelStatus,
  useLocalModelDownload,
  useLocalModelCancel,
  useLocalModelRemove,
} from '../../../../apis/aiRuntime/localModel';

const POLL_INTERVAL = 2000 // 2秒轮询间隔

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

// 模型种类配置
const MODEL_KINDS = [
  {
    kind: 'embedding' as const,
    name: '本地 Embedding 模型',
    description: 'Qwen3-Embedding-0.6B (ONNX)，用于知识库语义检索',
    icon: <CloudDownloadOutlined />,
  },
  {
    kind: 'ocr' as const,
    name: '本地 OCR 模型',
    description: 'PaddleOCR PP-OCRv6，用于图片文字识别',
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

export const LocalModelPage: React.FC = () => {
  const [modelStatuses, setModelStatuses] = useState<Record<string, string>>({});
  const [downloadingKinds, setDownloadingKinds] = useState<Set<string>>(new Set());
  const pollTimers = useRef<Record<string, ReturnType<typeof setInterval>>>({});

  // 查询状态
  const [, queryStatus] = useLocalModelStatus();

  // 下载
  const [, downloadModel] = useLocalModelDownload();

  // 取消下载
  const [, cancelDownload] = useLocalModelCancel();

  // 删除
  const [, removeModel] = useLocalModelRemove();

  // 轮询状态
  const startPolling = useCallback((kind: string) => {
    stopPolling(kind)
    pollTimers.current[kind] = setInterval(async () => {
      try {
        const result = await queryStatus({ data: { kind } })
        const status = result.data?.status ?? ''
        setModelStatuses((prev) => ({ ...prev, [kind]: status }))
        // 如果不再是 downloading 状态，停止轮询
        if (status !== 'downloading') {
          stopPolling(kind)
          setDownloadingKinds((prev) => {
            const next = new Set(prev)
            next.delete(kind)
            return next
          })
        }
      } catch {
        stopPolling(kind)
        setDownloadingKinds((prev) => {
          const next = new Set(prev)
          next.delete(kind)
          return next
        })
      }
    }, POLL_INTERVAL)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryStatus])

  const stopPolling = useCallback((kind: string) => {
    if (pollTimers.current[kind]) {
      clearInterval(pollTimers.current[kind])
      delete pollTimers.current[kind]
    }
  }, [])

  // 清理轮询
  useEffect(() => {
    const timers = pollTimers.current;
    return () => {
      Object.values(timers).forEach(clearInterval);
    };
  }, []);

  // 初始化时自动查询状态
  useEffect(() => {
    for (const model of MODEL_KINDS) {
      refreshStatus(model.kind)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 刷新状态
  const refreshStatus = useCallback(async (kind: string) => {
    const result = await queryStatus({ data: { kind } });
    setModelStatuses((prev) => ({ ...prev, [kind]: result.data?.status ?? '' }));
  }, [queryStatus]);

  // 下载
  const handleDownload = useCallback(async (kind: string) => {
    setDownloadingKinds((prev) => new Set(prev).add(kind));
    setModelStatuses((prev) => ({ ...prev, [kind]: 'downloading' }));
    // 开始轮询下载进度
    startPolling(kind)
    try {
      await downloadModel({ data: { kind } });
      // 下载完成后刷新状态并停止轮询
      stopPolling(kind)
      await refreshStatus(kind);
    } catch {
      // 下载失败，轮询会处理状态更新
    } finally {
      setDownloadingKinds((prev) => {
        const next = new Set(prev);
        next.delete(kind);
        return next;
      });
    }
  }, [downloadModel, refreshStatus, startPolling, stopPolling]);

  // 取消
  const handleCancel = useCallback(async (kind: string) => {
    stopPolling(kind)
    await cancelDownload({ data: { kind } });
    await refreshStatus(kind);
  }, [cancelDownload, refreshStatus, stopPolling]);

  // 删除
  const handleRemove = useCallback(async (kind: string) => {
    await removeModel({ data: { kind } });
    await refreshStatus(kind);
  }, [removeModel, refreshStatus]);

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
          const isDownloading = status === 'downloading' || downloadingKinds.has(model.kind);

          return (
            <ModelCard key={model.kind}>
              <ModelHeader>
                <ModelName>{model.icon} {model.name}</ModelName>
                <ModelMeta>
                  <Tag color={statusInfo.color}>{statusInfo.text}</Tag>
                </ModelMeta>
              </ModelHeader>
              <p style={{ color: Color.TextSecondary, fontSize: FontSize.Small, margin: 0 }}>
                {model.description}
              </p>
              {isDownloading && (
                <div style={{ marginTop: 12 }}>
                  <Progress percent={100} status="active" />
                </div>
              )}
              <ActionRow>
                {status === 'not_downloaded' && (
                  <Button type="primary" icon={<DownloadOutlined />} onClick={() => handleDownload(model.kind)}>
                    下载
                  </Button>
                )}
                {isDownloading && (
                  <Button danger icon={<CloseCircleOutlined />} onClick={() => handleCancel(model.kind)}>
                    取消
                  </Button>
                )}
                {status === 'ready' && (
                  <Button danger icon={<DeleteOutlined />} onClick={() => handleRemove(model.kind)}>
                    删除
                  </Button>
                )}
                {status === 'error' && (
                  <Button icon={<DownloadOutlined />} onClick={() => handleDownload(model.kind)}>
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