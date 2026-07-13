// info 本地 Embedding 模型下载按钮
// info  LocalEmbeddingDownloadButton.tsx 实现
// info 当知识库未设置 embedding 模型时，显示此按钮供用户下载并自动选择本地模型

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import {
  DownloadOutlined,
  LoadingOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import { useRequest } from '../../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../../consts/request';
import {
  LOCAL_EMBEDDING_UNIQUE_MODEL_ID,
  LOCAL_EMBEDDING_DIMENSIONS,
} from '../../../../../../../../shared/localEmbeddingConstants';
import {
  useLocalModelStatus,
  useLocalModelDownload,
  useLocalModelCancel,
} from '../../../../../../apis/aiRuntime/localModel';

type LocalModelStatus =
  'not_downloaded' | 'downloading' | 'ready' | 'error' | 'unsupported';

interface LocalEmbeddingDownloadButtonProps {
  /** 下载完成后自动选择本地模型 */
  onSelected: (modelId: string, dimensions: number) => void;
}

const LocalEmbeddingDownloadButton: React.FC<
  LocalEmbeddingDownloadButtonProps
> = ({ onSelected }) => {
  const [status, setStatus] = useState<LocalModelStatus>('not_downloaded');
  const mountedRef = useRef(true);
  const cancellingRef = useRef(false);

  // 查询状态
  const [, queryStatus] = useLocalModelStatus();

  // 下载
  const [, downloadModel] = useLocalModelDownload();

  // 取消下载
  const [, cancelDownload] = useLocalModelCancel();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 初始化时查询状态
  useEffect(() => {
    queryStatus({ data: { kind: 'embedding' } })
      .then((res: { data?: { status?: string } }) => {
        if (mountedRef.current)
          setStatus((res.data?.status as LocalModelStatus) ?? 'not_downloaded');
      })
      .catch(() => {
        // 状态探测是最佳尝试，失败保持默认
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 选择本地模型
  const select = useCallback(() => {
    if (mountedRef.current) {
      onSelected(LOCAL_EMBEDDING_UNIQUE_MODEL_ID, LOCAL_EMBEDDING_DIMENSIONS);
    }
  }, [onSelected]);

  // 下载
  const handleDownload = useCallback(async () => {
    setStatus('downloading');
    cancellingRef.current = false;
    try {
      await downloadModel({ data: { kind: 'embedding' } });
      // 下载完成后自动选择
      select();
    } catch {
      if (cancellingRef.current || !mountedRef.current) return;
      setStatus('error');
    }
  }, [downloadModel, select]);

  // 取消
  const handleCancel = useCallback(async () => {
    cancellingRef.current = true;
    try {
      await cancelDownload({ data: { kind: 'embedding' } });
    } finally {
      if (mountedRef.current) {
        setStatus('not_downloaded');
      }
    }
  }, [cancelDownload]);

  // 不支持的平台：隐藏按钮
  if (status === 'unsupported') return null;

  // 下载中
  if (status === 'downloading') {
    return (
      <Button
        size="small"
        icon={<LoadingOutlined />}
        danger
        onClick={handleCancel}
      >
        取消
      </Button>
    );
  }

  // 已就绪
  if (status === 'ready') {
    return (
      <Button
        size="small"
        icon={<CheckCircleOutlined />}
        type="primary"
        ghost
        onClick={select}
      >
        使用本地模型
      </Button>
    );
  }

  // 未下载
  return (
    <Button size="small" icon={<DownloadOutlined />} onClick={handleDownload}>
      下载本地模型
    </Button>
  );
};

export default LocalEmbeddingDownloadButton;
