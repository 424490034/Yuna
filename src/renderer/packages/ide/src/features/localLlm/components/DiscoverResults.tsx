/**
 * 模型发现窗口的结果列表：仓库卡片与下载操作。
 */
import type { ReactElement } from 'react';
import { useMemo } from 'react';
import { Button, Spin } from 'antd';
import {
  CheckCircleOutlined,
  DownloadOutlined,
  FileSearchOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  type LocalLlmDiscoverFile,
  type LocalLlmDiscoverModel,
  type LocalLlmModelDownloadStatus,
} from '../../../../../../../shared/localLlm/contracts';
import { formatBytes } from '../utils/modelFormat';
import { fitLabel, formatCount, VRAM_TIERS_GB } from './discoverHelpers';
import { ChipPill, TabPill } from '../theme/plinthShell.styles';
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
  TierRow,
  TierLabel,
  RecommendRow,
  RecommendText,
} from './discoverDialogStyled';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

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
  // 自动探测到的仓库文件详情
  probeMap: Record<string, LocalLlmDiscoverFile[]>;
  // 探测进行中
  probing: boolean;
  // 当前显存档位（GB）
  tierGb: number;
  // 切换档位
  onTier: (gb: number) => void;
  // 计算仓库推荐文件
  recommendedOf: (model: LocalLlmDiscoverModel) => LocalLlmDiscoverFile | null;
  // 计算仓库整体适配徽章
  badgeOf: (
    model: LocalLlmDiscoverModel,
  ) => { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } | null;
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
  const { downloadTask, models, recommendedOf } = props;
  // 界面翻译函数
  const t = useLocalLlmT();
  // 按本机可运行判断排序：有推荐 fits 文件的仓库优先
  const ordered = useMemo(() => {
    if (!models) {
      return [];
    }
    return [...models].sort((a, b) => {
      const aOk = recommendedOf(a)?.fit === 'fits' ? 1 : 0;
      const bOk = recommendedOf(b)?.fit === 'fits' ? 1 : 0;
      if (aOk !== bOk) {
        return bOk - aOk;
      }
      return b.downloads - a.downloads;
    });
  }, [models, recommendedOf]);
  if (props.loading) {
    return (
      <Notice>
        <Spin size="small" /> {t('llm.正在搜索…')}
      </Notice>
    );
  }
  if (props.failed) {
    return <Notice>{t('llm.此功能为增值功能，请联系开发者开通或获取支持。')}</Notice>;
  }
  if (props.models === null) {
    return <Notice>{t('llm.输入关键词后搜索 Hugging Face 上的 GGUF 仓库。')}</Notice>;
  }
  if (props.models.length === 0) {
    return <Notice>{t('llm.没有找到匹配的 GGUF 仓库。')}</Notice>;
  }
  return (
    <>
      <TierRow>
        <TierLabel>{t('llm.换个显存档位看看：')}</TierLabel>
        {VRAM_TIERS_GB.map((tier) => (
          <TabPill key={tier} type="button" $active={tier === props.tierGb} onClick={() => props.onTier(tier)}>
            {tier >= 24 ? t('llm.24 GB 以上') : `${tier} GB`}
          </TabPill>
        ))}
        {props.probing ? (
          <span>
            <Spin size="small" /> {t('llm.正在判断本机可运行性…')}
          </span>
        ) : null}
      </TierRow>
      <ResultList aria-label={t('llm.Hugging Face GGUF 搜索结果')}>
      {ordered.map((model) => {
        const badge = props.badgeOf(model);
        const recommended = props.recommendedOf(model);
        return (
        <ResultItem key={model.id}>
          <RepoHeader>
            <RepoMain>
              <RepoId>{model.id}</RepoId>
            </RepoMain>
            {badge ? <ChipPill $tone={badge.tone}>{badge.label}</ChipPill> : null}
            <Button
              type="text"
              size="small"
              icon={<FileSearchOutlined />}
              title={t('llm.查看 GGUF 文件')}
              aria-label={t('llm.查看 {{p0}} 的 GGUF 文件', { p0: model.id })}
              loading={props.filesLoadingId === model.id}
              disabled={props.filesLoadingId !== null && props.filesLoadingId !== model.id}
              onClick={() => props.onOpenFiles(model.id)}
            />
          </RepoHeader>
          <RepoMeta>
            {t('llm.下载 {{p0}} · 点赞 {{p1}} · {{p2}} · {{p3}} 个 GGUF 文件', {
              p0: formatCount(model.downloads),
              p1: formatCount(model.likes),
              p2: model.gated ? t('llm.需要授权') : t('llm.公开'),
              p3: model.ggufFiles.length,
            })}
          </RepoMeta>
          {model.ggufFiles.length > 0 ? (
            <RepoMeta>{model.ggufFiles.slice(0, 4).join(t('llm.、'))}</RepoMeta>
          ) : null}
          {recommended ? (
            <RecommendRow>
              <RecommendText>
                {t('llm.推荐文件：{{p0}}（约 {{p1}}），这台电脑可以跑起来', {
                  p0: recommended.quantization ?? recommended.name,
                  p1:
                    recommended.sizeBytes === null
                      ? t('llm.未知')
                      : formatBytes(recommended.sizeBytes),
                })}
              </RecommendText>
              <Button
                type="primary"
                shape="round"
                size="small"
                icon={<DownloadOutlined />}
                loading={
                  downloadTask?.repoId === model.id &&
                  downloadTask.fileName === recommended.name &&
                  isActive(downloadTask)
                }
                disabled={recommended.downloaded || isActive(downloadTask)}
                onClick={() => props.onDownload(model.id, recommended)}
              >
                {t('llm.下载这个')}
              </Button>
            </RecommendRow>
          ) : null}
          {props.detailId === model.id ? (
            <FileList aria-label={t('llm.{{p0}} 的 GGUF 文件', { p0: model.id })}>
              {props.detailFailed
                ? t('llm.此功能为增值功能，请联系开发者开通或获取支持。')
                : props.detailFiles.length === 0
                  ? t('llm.没有可用的 GGUF 文件详情。')
                  : props.detailFiles.map((file) => (
                      <FileRow key={file.name}>
                        <FileInfo>
                          {file.name} ·{' '}
                          {file.sizeBytes === null ? t('llm.大小未知') : formatBytes(file.sizeBytes)} ·{' '}
                          {file.quantization ?? t('llm.未知量化')}
                          {file.downloaded ? ` · ${t('llm.已下载')}` : ''}
                        </FileInfo>
                        <ChipPill
                          $tone={
                            file.fit === 'fits'
                              ? 'success'
                              : file.fit === 'partial'
                                ? 'warning'
                                : file.fit === 'too_large'
                                  ? 'danger'
                                  : 'neutral'
                          }
                          title={fitLabel(file.fit, t)}
                        >
                          {fitLabel(file.fit, t)}
                        </ChipPill>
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
                          title={t('llm.下载此 GGUF 文件')}
                          aria-label={t('llm.下载 {{p0}}', { p0: file.name })}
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
                      ? t('llm.{{p0}} 下载完成，模型目录会自动重扫。', {
                          p0: downloadTask.fileName,
                        })
                      : downloadTask.state === 'cancelled'
                        ? t('llm.{{p0}} 已取消下载，可重新点击下载继续（保留断点）。', {
                            p0: downloadTask.fileName,
                          })
                        : downloadTask.state === 'failed'
                          ? t('llm.{{p0}} 下载失败：{{p1}}', {
                              p0: downloadTask.fileName,
                              p1: downloadTask.error ?? t('llm.未知错误'),
                            })
                          : t('llm.{{p0}}：{{p1}} · {{p2}}', {
                              p0: downloadTask.fileName,
                              p1: downloadTask.state,
                              p2: downloadTask.totalBytes
                                ? `${Math.min(
                                    100,
                                    Math.round(
                                      (downloadTask.loadedBytes / downloadTask.totalBytes) * 100,
                                    ),
                                  )}%`
                                : t('llm.{{p0}} 字节', { p0: downloadTask.loadedBytes }),
                            })}
                  </span>
                  {isActive(downloadTask) ? (
                    <Button
                      type="text"
                      size="small"
                      icon={<StopOutlined />}
                      title={t('llm.取消下载')}
                      aria-label={t('llm.取消下载')}
                      loading={props.cancelLoading}
                      disabled={props.cancelLoading}
                      onClick={props.onCancel}
                    />
                  ) : null}
                </DownloadMeta>
              ) : null}
              {props.downloadRequestFailed ? (
                <DownloadMeta>{t('llm.此功能为增值功能，请联系开发者开通或获取支持。')}</DownloadMeta>
              ) : null}
            </FileList>
          ) : null}
        </ResultItem>
        );
      })}
      </ResultList>
    </>
  );
}
