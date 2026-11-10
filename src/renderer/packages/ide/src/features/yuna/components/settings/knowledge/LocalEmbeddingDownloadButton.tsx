// info 本地 Embedding 模型下载/选择按钮
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import {
  CheckCircleOutlined,
  DownloadOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import {
  LOCAL_EMBEDDING_DIMENSIONS,
  LOCAL_EMBEDDING_UNIQUE_MODEL_ID,
} from '../../../../../../../../../shared/localEmbeddingConstants';
import {
  useLocalModelCancel,
  useLocalModelDownload,
  useLocalModelStatus,
} from '../tools/localModelsApi';

/** 本地模型状态 */
type LocalModelStatus = 'not_downloaded' | 'downloading' | 'ready' | 'error' | 'unsupported';

/** 下载按钮入参 */
interface LocalEmbeddingDownloadButtonProps {
  /** 下载或选择后回填模型 ID 与维度 */
  onSelected: (modelId: string, dimensions: number) => void;
}

/** 本地 Embedding 下载按钮 */
export function LocalEmbeddingDownloadButton(props: LocalEmbeddingDownloadButtonProps) {
  const { onSelected } = props;
  const [status, setStatus] = useState<LocalModelStatus>('not_downloaded');
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);
  const [, queryStatus] = useLocalModelStatus();
  const [, downloadModel] = useLocalModelDownload();
  const [, cancelDownload] = useLocalModelCancel();
  const queryRef = useRef(queryStatus);
  queryRef.current = queryStatus;

  useEffect(() => {
    mountedRef.current = true;
    queryRef
      .current({ data: { kind: 'embedding' } })
      .then((result) => {
        if (mountedRef.current) {
          setStatus((result?.data?.status as LocalModelStatus) ?? 'not_downloaded');
        }
      })
      .catch(() => undefined);
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** 选择本地模型 */
  const select = useCallback(() => {
    onSelected(LOCAL_EMBEDDING_UNIQUE_MODEL_ID, LOCAL_EMBEDDING_DIMENSIONS);
  }, [onSelected]);

  /** 下载模型 */
  const download = useCallback(async () => {
    setBusy(true);
    setStatus('downloading');
    try {
      await downloadModel({ data: { kind: 'embedding' } });
      if (mountedRef.current) {
        setStatus('ready');
        select();
      }
    } catch {
      if (mountedRef.current) setStatus('error');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [downloadModel, select]);

  /** 取消下载 */
  const cancel = useCallback(async () => {
    setBusy(true);
    try {
      await cancelDownload({ data: { kind: 'embedding' } });
      if (mountedRef.current) setStatus('not_downloaded');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [cancelDownload]);

  if (status === 'unsupported') return null;
  if (status === 'downloading') {
    return (
      <Button size="small" danger icon={<LoadingOutlined />} loading={busy} onClick={() => void cancel()}>
        取消下载
      </Button>
    );
  }
  if (status === 'ready') {
    return (
      <Button size="small" type="primary" ghost icon={<CheckCircleOutlined />} onClick={select}>
        使用本地模型
      </Button>
    );
  }
  return (
    <Button size="small" icon={<DownloadOutlined />} loading={busy} onClick={() => void download()}>
      下载本地模型
    </Button>
  );
}
