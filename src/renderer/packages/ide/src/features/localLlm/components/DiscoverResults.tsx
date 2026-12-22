/**
 * 模型发现窗口的结果列表：仓库卡片与下载操作。
 */
import type { ReactElement } from 'react';
import { Button, Spin } from 'antd';
import {
  CheckCircleOutlined,
  DownloadOutlined,
  FileSearchOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmDiscoverFile,
  type LocalLlmDiscoverModel,
  type LocalLlmModelDownloadStatus,
} from '../../../../../../../shared/localLlm/contracts';
import { formatBytes } from '../utils/modelFormat';
import { fitLabel, formatCount } from './discoverHelpers';
import {
  ResultList,
  ResultItem,
  RepoId,
  RepoHeader,
  RepoMain,
  RepoMeta,
  FileList,
  FileRow,
  FileInfo,
  DownloadMeta,
  Notice,
} from './discoverDialogStyled';

// 是否运行中的下载
function isActive(task: LocalLlmModelDownloadStatus | null): boolean {
  return (
    !!task &&
    (task.state === 'queued' || task.state === 'downloading' || task.state === 'verifying')
  );
}

// 结果列表属性
interface DiscoverResultsProps {
  loading: boolean;
  failed: boolean;
  models: LocalLlmDiscoverModel[] | null;
  filesLoadingId: string | null;
  detailId: string | null;
  detailFiles: LocalLlmDiscoverFile[];
  detailFailed: boolean;
  downloadTask: LocalLlmModelDownloadStatus | null;
  downloadRequestFailed: boolean;
  cancelLoading: boolean;
  onOpenFiles: (id: string) => void;
  onDownload: (repoId: string, file: LocalLlmDiscoverFile) => void;
  onCancel: () => void;
}

// 搜索结果列表
export function DiscoverResults(props: DiscoverResultsProps): ReactElement {
  const { downloadTask } = props;
  if (props.loading) {
    return (
      <Notice>
        <Spin size="small" /> 正在搜索…
      </Notice>
    );
  }
  if (props.failed) {
    return <Notice>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</Notice>;
  }
  if (props.models === null) {
    return <Notice>输入关键词后搜索 Hugging Face 上的 GGUF 仓库。</Notice>;
  }
  if (props.models.length === 0) {
    return <Notice>没有找到匹配的 GGUF 仓库。</Notice>;
  }
  return (
    <ResultList aria-label="Hugging Face GGUF 搜索结果">
      {props.models.map((model) => (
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
              loading={props.filesLoadingId === model.id}
              disabled={props.filesLoadingId !== null && props.filesLoadingId !== model.id}
              onClick={() => props.onOpenFiles(model.id)}
            />
          </RepoHeader>
          <RepoMeta>
            下载 {formatCount(model.downloads)} · 点赞 {formatCount(model.likes)} ·{' '}
            {model.gated ? '需要授权' : '公开'} · {model.ggufFiles.length} 个 GGUF 文件
          </RepoMeta>
          {model.ggufFiles.length > 0 ? (
            <RepoMeta>{model.ggufFiles.slice(0, 4).join('、')}</RepoMeta>
          ) : null}
          {props.detailId === model.id ? (
            <FileList aria-label={`${model.id} 的 GGUF 文件`}>
              {props.detailFailed
                ? LOCAL_LLM_UNAVAILABLE_MESSAGE
                : props.detailFiles.length === 0
                  ? '没有可用的 GGUF 文件详情。'
                  : props.detailFiles.map((file) => (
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
                            isActive(downloadTask)
                          }
                          disabled={
                            file.downloaded ||
                            (downloadTask?.repoId === model.id &&
                              downloadTask.fileName === file.name &&
                              downloadTask.state === 'done') ||
                            Boolean(
                              isActive(downloadTask) &&
                                (downloadTask?.repoId !== model.id ||
                                  downloadTask?.fileName !== file.name),
                            )
                          }
                          onClick={() => props.onDownload(model.id, file)}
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
                                ? `${Math.min(
                                    100,
                                    Math.round((downloadTask.loadedBytes / downloadTask.totalBytes) * 100),
                                  )}%`
                                : `${downloadTask.loadedBytes} 字节`
                            }`}
                  </span>
                  {isActive(downloadTask) ? (
                    <Button
                      type="text"
                      size="small"
                      icon={<StopOutlined />}
                      title="取消下载"
                      aria-label="取消下载"
                      loading={props.cancelLoading}
                      disabled={props.cancelLoading}
                      onClick={props.onCancel}
                    />
                  ) : null}
                </DownloadMeta>
              ) : null}
              {props.downloadRequestFailed ? (
                <DownloadMeta>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</DownloadMeta>
              ) : null}
            </FileList>
          ) : null}
        </ResultItem>
      ))}
    </ResultList>
  );
}
