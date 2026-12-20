/**
 * Hugging Face GGUF 模型发现窗口：搜索并展示仓库结果。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Spin } from 'antd';
import {
  CheckCircleOutlined,
  DownloadOutlined,
  FileSearchOutlined,
  StopOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmDiscoverFile,
  type LocalLlmDiscoverModel,
  type LocalLlmModelDownloadStatus,
  type LocalLlmModelUpdateNotice,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../yuna/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import { formatBytes } from '../utils/modelFormat';

// 结果列表容器
const ResultList = styled.ul`
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 单个仓库条目
const ResultItem = styled.li`
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.background};
`;

// 仓库 ID
const RepoId = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: 600;
  overflow-wrap: anywhere;
`;

// 仓库标题行（名称与查看文件按钮）
const RepoHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
`;

// 仓库主要信息列
const RepoMain = styled.div`
  min-width: 0;
`;

// 仓库元信息
const RepoMeta = styled.div`
  margin-top: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// GGUF 文件详情列表
const FileList = styled.div`
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid ${theme.borderSoft};
  color: ${theme.textMuted};
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 单个 GGUF 文件行
const FileRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// GGUF 文件信息
const FileInfo = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
`;

// 下载状态行
const DownloadMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 空结果或失败提示
const Notice = styled.div`
  padding: 24px 12px;
  text-align: center;
  color: ${theme.textMuted};
`;

// 更新检查结果区域
const UpdatesBox = styled.div`
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 更新检查按钮行
const UpdatesAction = styled.div`
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
`;

// 单条更新检查结果行
const UpdateRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// 数量格式化
function formatCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

// 文件内存适配结果文案
function fitLabel(fit: LocalLlmDiscoverFile['fit']): string {
  switch (fit) {
    case 'fits':
      return '可放入单张显卡显存';
    case 'partial':
      return '可能需部分卸载到 CPU / 内存';
    case 'too_large':
      return '当前显存与内存可能不够';
    default:
      return '适配情况未知';
  }
}

// 更新检查状态文案
function updateStateLabel(state: LocalLlmModelUpdateNotice['state']): string {
  switch (state) {
    case 'update':
      return '有更新';
    case 'removed':
      return '上游已移除';
    case 'missing':
      return '本地文件缺失';
    default:
      return '无更新';
  }
}

// 发现窗口属性
interface DiscoverDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
}

// Hugging Face 模型发现窗口
export function DiscoverDialog(props: DiscoverDialogProps): ReactElement {
  // 搜索关键词
  const [query, setQuery] = useState('');
  // 搜索结果
  const [models, setModels] = useState<LocalLlmDiscoverModel[] | null>(null);
  // 搜索中
  const [loading, setLoading] = useState(false);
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

  // 触发搜索；搜索中忽略重复触发
  const handleSearch = useCallback(
    async (value: string) => {
      const keyword = value.trim();
      if (!keyword || loading) {
        return;
      }
      setLoading(true);
      setFailed(false);
      try {
        setModels(await localLlmApi.discoverModels(keyword, 20));
      } catch {
        setFailed(true);
        setModels(null);
      } finally {
        setLoading(false);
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

  // 下载任务处于进行中时轮询状态
  useEffect(() => {
    if (
      !downloadTask ||
      downloadTask.state === 'done' ||
      downloadTask.state === 'failed' ||
      downloadTask.state === 'cancelled'
    ) {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getDiscoverDownloadStatus(downloadTask.taskId)
        .then(setDownloadTask)
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [downloadTask]);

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
      open={props.open}
      title="发现 GGUF 模型"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Input.Search
        value={query}
        placeholder="搜索 Hugging Face GGUF 仓库，例如 qwen2.5"
        allowClear
        enterButton="搜索"
        loading={loading}
        disabled={loading}
        onChange={(event) => setQuery(event.target.value)}
        onSearch={(value) => {
          void handleSearch(value);
        }}
      />
      <UpdatesAction>
        <Button
          type="text"
          size="small"
          icon={<SyncOutlined />}
          title="检查已下载模型更新"
          aria-label="检查已下载模型更新"
          loading={updatesLoading}
          disabled={updatesLoading}
          onClick={() => {
            void handleCheckUpdates();
          }}
        />
      </UpdatesAction>
      {updatesFailed ? (
        <UpdatesBox>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</UpdatesBox>
      ) : updateNotices ? (
        <UpdatesBox aria-label="模型更新检查结果">
          {updateNotices.length === 0
            ? '没有已下载的 Hugging Face 模型来源记录。'
            : updateNotices.map((notice) => (
                <UpdateRow key={`${notice.repoId}/${notice.fileName}`}>
                  <span>
                    {notice.repoId} · {notice.fileName} · {updateStateLabel(notice.state)}
                  </span>
                  {notice.state === 'update' ? (
                    <Button
                      type="text"
                      size="small"
                      icon={<DownloadOutlined />}
                      title="下载更新并替换旧文件"
                      aria-label={`下载更新 ${notice.fileName}`}
                      loading={
                        downloadTask?.repoId === notice.repoId &&
                        downloadTask.fileName === notice.fileName &&
                        (downloadTask.state === 'queued' ||
                          downloadTask.state === 'downloading' ||
                          downloadTask.state === 'verifying')
                      }
                      disabled={Boolean(
                        downloadTask &&
                          (downloadTask.state === 'queued' ||
                            downloadTask.state === 'downloading' ||
                            downloadTask.state === 'verifying') &&
                          (downloadTask.repoId !== notice.repoId ||
                            downloadTask.fileName !== notice.fileName),
                      )}
                      onClick={() => {
                        void handleApplyUpdate(notice);
                      }}
                    />
                  ) : null}
                </UpdateRow>
              ))}
        </UpdatesBox>
      ) : null}
      {loading ? (
        <Notice>
          <Spin size="small" /> 正在搜索…
        </Notice>
      ) : failed ? (
        <Notice>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</Notice>
      ) : models === null ? (
        <Notice>输入关键词后搜索 Hugging Face 上的 GGUF 仓库。</Notice>
      ) : models.length === 0 ? (
        <Notice>没有找到匹配的 GGUF 仓库。</Notice>
      ) : (
        <ResultList aria-label="Hugging Face GGUF 搜索结果">
          {models.map((model) => (
            <ResultItem key={model.id}>
              <RepoHeader>
                <RepoMain>
                  <RepoId>{model.id}</RepoId>
                </RepoMain>
                <Button
                  type="text"
                  size="small"
                  icon={<FileSearchOutlined />}
                  title="查看 GGUF 文件"
                  aria-label={`查看 ${model.id} 的 GGUF 文件`}
                  loading={filesLoadingId === model.id}
                  disabled={filesLoadingId !== null && filesLoadingId !== model.id}
                  onClick={() => {
                    void handleOpenFiles(model.id);
                  }}
                />
              </RepoHeader>
              <RepoMeta>
                下载 {formatCount(model.downloads)} · 点赞 {formatCount(model.likes)} ·{' '}
                {model.gated ? '需要授权' : '公开'} · {model.ggufFiles.length} 个 GGUF 文件
              </RepoMeta>
              {model.ggufFiles.length > 0 ? (
                <RepoMeta>{model.ggufFiles.slice(0, 4).join('、')}</RepoMeta>
              ) : null}
              {detailId === model.id ? (
                <FileList aria-label={`${model.id} 的 GGUF 文件`}>
                  {detailFailed
                    ? LOCAL_LLM_UNAVAILABLE_MESSAGE
                    : detailFiles.length === 0
                      ? '没有可用的 GGUF 文件详情。'
                      : detailFiles.map((file) => (
                          <FileRow key={file.name}>
                            <FileInfo>
                              {file.name} ·{' '}
                              {file.sizeBytes === null ? '大小未知' : formatBytes(file.sizeBytes)} ·{' '}
                              {file.quantization ?? '未知量化'} · {fitLabel(file.fit)}
                              {file.downloaded ? ' · 已下载' : ''}
                            </FileInfo>
                            <Button
                              type="text"
                              size="small"
                              icon={
                                downloadTask?.repoId === model.id &&
                                downloadTask.fileName === file.name &&
                                downloadTask.state === 'done' ? (
                                  <CheckCircleOutlined />
                                ) : (
                                  <DownloadOutlined />
                                )
                              }
                              title="下载此 GGUF 文件"
                              aria-label={`下载 ${file.name}`}
                              loading={
                                downloadTask?.repoId === model.id &&
                                downloadTask.fileName === file.name &&
                                (downloadTask.state === 'queued' ||
                                  downloadTask.state === 'downloading' ||
                                  downloadTask.state === 'verifying')
                              }
                              disabled={
                                file.downloaded ||
                                (downloadTask?.repoId === model.id &&
                                  downloadTask.fileName === file.name &&
                                  downloadTask.state === 'done') ||
                                Boolean(
                                  downloadTask &&
                                    (downloadTask.state === 'queued' ||
                                      downloadTask.state === 'downloading' ||
                                      downloadTask.state === 'verifying') &&
                                    (downloadTask.repoId !== model.id ||
                                      downloadTask.fileName !== file.name),
                                )
                              }
                              onClick={() => {
                                void handleStartDownload(model.id, file);
                              }}
                            />
                          </FileRow>
                        ))}
                  {downloadTask && downloadTask.repoId === model.id ? (
                    <DownloadMeta>
                      <span>
                        {downloadTask.state === 'done'
                        ? `${downloadTask.fileName} 下载完成，模型目录会自动重扫。`
                          : downloadTask.state === 'cancelled'
                            ? `${downloadTask.fileName} 已取消下载，可重新点击下载继续（保留断点）。`
                            : downloadTask.state === 'failed'
                              ? `${downloadTask.fileName} 下载失败：${downloadTask.error ?? '未知错误'}`
                              : `${downloadTask.fileName}：${downloadTask.state} · ${
                                  downloadTask.totalBytes
                                    ? `${Math.min(100, Math.round((downloadTask.loadedBytes / downloadTask.totalBytes) * 100))}%`
                                    : `${downloadTask.loadedBytes} 字节`
                                }`}
                      </span>
                      {downloadTask.state === 'queued' ||
                      downloadTask.state === 'downloading' ||
                      downloadTask.state === 'verifying' ? (
                        <Button
                          type="text"
                          size="small"
                          icon={<StopOutlined />}
                          title="取消下载"
                          aria-label="取消下载"
                          loading={cancelLoading}
                          disabled={cancelLoading}
                          onClick={() => {
                            void handleCancelDownload();
                          }}
                        />
                      ) : null}
                    </DownloadMeta>
                  ) : null}
                  {downloadRequestFailed ? (
                    <DownloadMeta>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</DownloadMeta>
                  ) : null}
                </FileList>
              ) : null}
            </ResultItem>
          ))}
        </ResultList>
      )}
    </Modal>
  );
}
