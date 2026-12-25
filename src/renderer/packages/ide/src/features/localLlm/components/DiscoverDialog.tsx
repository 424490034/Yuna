/**
 * Hugging Face GGUF 模型发现窗口：搜索并展示仓库结果。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Input, Modal } from 'antd';
import {
  type LocalLlmDiscoverFile,
  type LocalLlmDiscoverModel,
  type LocalLlmModelDownloadStatus,
  type LocalLlmModelUpdateNotice,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { DiscoverUpdates } from './DiscoverUpdates';
import { DiscoverResults } from './DiscoverResults';
import {
  defaultTierGb,
  isActiveDownload,
  pickRecommendedFile,
  repoFitBadge,
} from './discoverHelpers';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 自动探测详情的前 N 个仓库
const PROBE_TOP_N = 6;

// 发现窗口属性
interface DiscoverDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
}

// Hugging Face 模型发现窗口
export function DiscoverDialog(props: DiscoverDialogProps): ReactElement {
  // 界面翻译函数
  const t = useLocalLlmT();
  // 搜索关键词
  const [query, setQuery] = useState('');
  // 搜索结果
  const [models, setModels] = useState<LocalLlmDiscoverModel[] | null>(null);
  // 搜索中
  const [loading, setLoading] = useState(false);
  // 搜索批次号：旧搜索的后台文件探测结果不得覆盖新搜索结果
  const searchSeqRef = useRef(0);
  // 搜索失败
  const [failed, setFailed] = useState(false);
  // 正在读取文件详情的仓库 ID
  const [filesLoadingId, setFilesLoadingId] = useState<string | null>(null);
  // 已展开文件详情的仓库 ID
  const [detailId, setDetailId] = useState<string | null>(null);
  // 已展开的文件详情
  const [detailFiles, setDetailFiles] = useState<LocalLlmDiscoverFile[]>([]);
  // 读取文件详情失败
  const [detailFailed, setDetailFailed] = useState(false);
  // 当前下载任务
  const [downloadTask, setDownloadTask] = useState<LocalLlmModelDownloadStatus | null>(null);
  // 发起下载请求失败
  const [downloadRequestFailed, setDownloadRequestFailed] = useState(false);
  // 取消下载请求中
  const [cancelLoading, setCancelLoading] = useState(false);
  // 更新检查结果
  const [updateNotices, setUpdateNotices] = useState<LocalLlmModelUpdateNotice[] | null>(null);
  // 更新检查中
  const [updatesLoading, setUpdatesLoading] = useState(false);
  // 更新检查失败
  const [updatesFailed, setUpdatesFailed] = useState(false);
  // 自动探测到的仓库文件详情（repoId -> files）
  const [probeMap, setProbeMap] = useState<Record<string, LocalLlmDiscoverFile[]>>({});
  // 探测进行中
  const [probing, setProbing] = useState(false);
  // 显存档位（GB）
  const [tierGb, setTierGb] = useState<number>(12);

  // 打开窗口时读取本机最大显存，初始化默认档位
  useEffect(() => {
    if (!props.open) {
      return;
    }
    let active = true;
    void localLlmApi
      .readSnapshot()
      .then((snapshot) => {
        if (!active) {
          return;
        }
        const gpus = snapshot.capabilities?.hardware?.gpus ?? [];
        const maxGpu = gpus.reduce((max, gpu) => Math.max(max, gpu.memoryBytes), 0);
        setTierGb(defaultTierGb(maxGpu));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [props.open]);

  // 触发搜索；搜索中忽略重复触发
  const handleSearch = useCallback(
    async (value: string) => {
      const keyword = value.trim();
      if (!keyword || loading) {
        return;
      }
      const seq = ++searchSeqRef.current;
      setLoading(true);
      setFailed(false);
      try {
        const found = await localLlmApi.discoverModels(keyword, 20);
        if (seq !== searchSeqRef.current) return;
        setModels(found);
        setProbeMap({});
        // 自动探测前几个仓库的文件大小，用于本机可运行判断与推荐
        const targets = found.slice(0, PROBE_TOP_N);
        if (targets.length > 0) {
          setProbing(true);
          void Promise.allSettled(
            targets.map(async (model) => ({
              id: model.id,
              files: await localLlmApi.discoverModelFiles(model.id),
            })),
          )
            .then((results) => {
              if (seq !== searchSeqRef.current) return;
              const next: Record<string, LocalLlmDiscoverFile[]> = {};
              for (const item of results) {
                if (item.status === 'fulfilled') {
                  next[item.value.id] = item.value.files;
                }
              }
              setProbeMap(next);
            })
            .finally(() => {
              if (seq === searchSeqRef.current) setProbing(false);
            });
        }
      } catch {
        if (seq === searchSeqRef.current) {
          setFailed(true);
          setModels(null);
        }
      } finally {
        if (seq === searchSeqRef.current) setLoading(false);
      }
    },
    [loading],
  );

  // 查看某个仓库的 GGUF 文件详情
  const handleOpenFiles = useCallback(
    async (id: string) => {
      if (filesLoadingId !== null) {
        return;
      }
      if (detailId === id) {
        setDetailId(null);
        setDetailFiles([]);
        setDetailFailed(false);
        return;
      }
      setFilesLoadingId(id);
      setDetailFailed(false);
      try {
        setDetailFiles(await localLlmApi.discoverModelFiles(id));
        setDetailId(id);
      } catch {
        setDetailId(id);
        setDetailFiles([]);
        setDetailFailed(true);
      } finally {
        setFilesLoadingId(null);
      }
    },
    [detailId, filesLoadingId],
  );

  // 弹窗打开且下载任务处于活跃进行中时才轮询（暂停、完成或关闭弹窗即停止）
  const downloadPollId = downloadTask?.taskId ?? null;
  const downloadPollActive = Boolean(downloadTask && isActiveDownload(downloadTask.state));
  useEffect(() => {
    if (!props.open || !downloadPollId || !downloadPollActive) {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getDiscoverDownloadStatus(downloadPollId)
        .then(setDownloadTask)
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [downloadPollActive, downloadPollId, props.open]);

  // 开始下载一个 GGUF 文件
  const handleStartDownload = useCallback(
    async (repoId: string, file: LocalLlmDiscoverFile) => {
      if (
        downloadTask &&
        (downloadTask.state === 'queued' ||
          downloadTask.state === 'downloading' ||
          downloadTask.state === 'verifying')
      ) {
        return;
      }
      setDownloadRequestFailed(false);
      try {
        setDownloadTask(
          await localLlmApi.startDiscoverDownload({
            repoId,
            fileName: file.name,
            sha256: file.sha256,
            sizeBytes: file.sizeBytes,
          }),
        );
      } catch {
        setDownloadRequestFailed(true);
      }
    },
    [downloadTask],
  );

  // 检查已下载模型是否有远端更新
  const handleCheckUpdates = useCallback(async () => {
    if (updatesLoading) {
      return;
    }
    setUpdatesLoading(true);
    setUpdatesFailed(false);
    try {
      setUpdateNotices((await localLlmApi.checkModelUpdates()).notices);
    } catch {
      setUpdatesFailed(true);
      setUpdateNotices(null);
    } finally {
      setUpdatesLoading(false);
    }
  }, [updatesLoading]);

  // 任意下载/更新完成后，自动重新检查已下载模型的上游状态
  useEffect(() => {
    if (downloadTask?.state !== 'done') {
      return;
    }
    let active = true;
    void localLlmApi
      .checkModelUpdates()
      .then((result) => {
        if (active) {
          setUpdateNotices(result.notices);
          setUpdatesFailed(false);
        }
      })
      .catch(() => {
        if (active) {
          setUpdatesFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [downloadTask?.state, downloadTask?.taskId]);

  // 下载并替换已存在的模型文件
  const handleApplyUpdate = useCallback(
    async (notice: LocalLlmModelUpdateNotice) => {
      if (
        downloadTask &&
        (downloadTask.state === 'queued' ||
          downloadTask.state === 'downloading' ||
          downloadTask.state === 'verifying')
      ) {
        return;
      }
      setDownloadRequestFailed(false);
      try {
        setDownloadTask(
          await localLlmApi.startDiscoverDownload({
            repoId: notice.repoId,
            fileName: notice.fileName,
            sha256: notice.remoteSha256,
            sizeBytes: notice.remoteSizeBytes,
            replace: true,
          }),
        );
      } catch {
        setDownloadRequestFailed(true);
      }
    },
    [downloadTask],
  );

  // 取消当前下载任务
  const handleCancelDownload = useCallback(async () => {
    if (!downloadTask || cancelLoading) {
      return;
    }
    setCancelLoading(true);
    try {
      setDownloadTask(await localLlmApi.cancelDiscoverDownload(downloadTask.taskId));
    } catch {
      setDownloadRequestFailed(true);
    } finally {
      setCancelLoading(false);
    }
  }, [cancelLoading, downloadTask]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.发现 GGUF 模型')}
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Input.Search
        value={query}
        placeholder={t('llm.搜索 Hugging Face GGUF 仓库，例如 qwen2.5')}
        allowClear
        enterButton={t('llm.搜索')}
        loading={loading}
        disabled={loading}
        onChange={(event) => setQuery(event.target.value)}
        onSearch={(value) => {
          void handleSearch(value);
        }}
      />
      <DiscoverUpdates
        updatesLoading={updatesLoading}
        updatesFailed={updatesFailed}
        updateNotices={updateNotices}
        downloadActive={isActiveDownload(downloadTask?.state)}
        downloadNoticeKey={downloadTask && isActiveDownload(downloadTask.state) ? `${downloadTask.repoId}/${downloadTask.fileName}` : null}
        onCheck={() => void handleCheckUpdates()}
        onApply={(notice) => void handleApplyUpdate(notice)}
      />
      <DiscoverResults
        loading={loading}
        failed={failed}
        models={models}
        probeMap={probeMap}
        probing={probing}
        tierGb={tierGb}
        onTier={setTierGb}
        recommendedOf={(model) => pickRecommendedFile(probeMap[model.id] ?? [], tierGb * 1024 * 1024 * 1024)}
        badgeOf={(model) => repoFitBadge(probeMap[model.id] ?? [], tierGb * 1024 * 1024 * 1024, t)}
        filesLoadingId={filesLoadingId}
        detailId={detailId}
        detailFiles={detailFiles}
        detailFailed={detailFailed}
        downloadTask={downloadTask}
        downloadRequestFailed={downloadRequestFailed}
        cancelLoading={cancelLoading}
        onOpenFiles={(id) => void handleOpenFiles(id)}
        onDownload={(repoId, file) => void handleStartDownload(repoId, file)}
        onCancel={() => void handleCancelDownload()}
      />
    </Modal>
  );
}
