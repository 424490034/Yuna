import React from 'react';
import { Button } from 'antd';
import {
  CheckCircleOutlined,
  CloudDownloadOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
  PauseCircleOutlined,
} from '@ant-design/icons';
import type { AutoUpdateStatus } from '../types';
import { clampPercent, formatBytes } from '../utils';
import {
  NoticeActions,
  NoticeBody,
  NoticeCard,
  NoticeDesc,
  NoticeIcon,
  NoticeTitle,
  ProgressFill,
  ProgressMeta,
  ProgressTrack,
  ReleaseNotes,
} from '../detailStyles';

/** 更新详情卡属性 */
interface UpdateNoticeProps {
  /** 当前更新状态 */
  status: AutoUpdateStatus;
  /** 是否正在发起下载 */
  downloading: boolean;
  /** 是否正在安装重启 */
  installing: boolean;
  /** 下载可用更新 */
  onDownload: () => void;
  /** 打开重启确认 */
  onRequestInstall: () => void;
}

/** 根据更新状态展示详情与可用操作 */
export const UpdateNotice = ({
  status,
  downloading,
  installing,
  onDownload,
  onRequestInstall,
}: UpdateNoticeProps) => {
  if (status.state === 'available') {
    const hasNotes = Boolean(status.info.releaseNotes?.trim());
    return (
      <NoticeCard aria-label="可用更新详情">
        <NoticeIcon $tone="primary" aria-hidden="true">
          <DownloadOutlined />
        </NoticeIcon>
        <NoticeBody>
          <NoticeTitle>发现新版本 v{status.info.version}</NoticeTitle>
          {hasNotes && (
            <>
              <NoticeDesc>更新内容</NoticeDesc>
              <ReleaseNotes>{status.info.releaseNotes}</ReleaseNotes>
            </>
          )}
          <NoticeActions>
            <Button
              type="primary"
              loading={downloading}
              disabled={downloading}
              onClick={onDownload}
            >
              {downloading ? '正在开始下载...' : '立即下载'}
            </Button>
          </NoticeActions>
        </NoticeBody>
      </NoticeCard>
    );
  }

  if (status.state === 'downloading') {
    const percent = clampPercent(status.progress.percent);
    const speed =
      status.progress.bytesPerSecond > 0
        ? `${formatBytes(status.progress.bytesPerSecond)}/s`
        : '正在估算速度';
    return (
      <NoticeCard aria-label="更新下载进度">
        <NoticeIcon $tone="primary" aria-hidden="true">
          <CloudDownloadOutlined />
        </NoticeIcon>
        <NoticeBody>
          <NoticeTitle>正在下载更新 {percent.toFixed(1)}%</NoticeTitle>
          <ProgressTrack
            role="progressbar"
            aria-label="更新下载进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
          >
            <ProgressFill $percent={percent} />
          </ProgressTrack>
          <ProgressMeta>
            <span>
              {formatBytes(status.progress.transferred)} /{' '}
              {formatBytes(status.progress.total)}
            </span>
            <span>{speed}</span>
          </ProgressMeta>
        </NoticeBody>
      </NoticeCard>
    );
  }

  if (status.state === 'paused') {
    const percent = clampPercent(status.progress.percent);
    return (
      <NoticeCard aria-label="更新下载已暂停">
        <NoticeIcon $tone="muted" aria-hidden="true">
          <PauseCircleOutlined />
        </NoticeIcon>
        <NoticeBody>
          <NoticeTitle>更新下载已暂停 {percent.toFixed(1)}%</NoticeTitle>
          <ProgressTrack
            role="progressbar"
            aria-label="更新下载暂停进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
          >
            <ProgressFill $percent={percent} />
          </ProgressTrack>
          <ProgressMeta>
            <span>
              {formatBytes(status.progress.transferred)} /{' '}
              {formatBytes(status.progress.total)}
            </span>
            <span>已暂停</span>
          </ProgressMeta>
          <NoticeDesc>
            可在下载中心继续、取消或重试该任务。
          </NoticeDesc>
        </NoticeBody>
      </NoticeCard>
    );
  }

  if (status.state === 'downloaded') {
    return (
      <NoticeCard aria-label="更新已下载">
        <NoticeIcon $tone="success" aria-hidden="true">
          <CheckCircleOutlined />
        </NoticeIcon>
        <NoticeBody>
          <NoticeTitle>更新已下载完成</NoticeTitle>
          <NoticeDesc>
            重启 Yuna 以应用更新。重启前会再次确认，下载与安装均由你决定。
          </NoticeDesc>
          <NoticeActions>
            <Button
              type="primary"
              loading={installing}
              disabled={installing}
              onClick={onRequestInstall}
            >
              {installing ? '正在重启...' : '立即重启'}
            </Button>
          </NoticeActions>
        </NoticeBody>
      </NoticeCard>
    );
  }

  if (status.state === 'error') {
    return (
      <NoticeCard aria-label="更新错误">
        <NoticeIcon $tone="warning" aria-hidden="true">
          <ExclamationCircleOutlined />
        </NoticeIcon>
        <NoticeBody>
          <NoticeTitle>更新遇到问题</NoticeTitle>
          <NoticeDesc role="alert">{status.message}</NoticeDesc>
        </NoticeBody>
      </NoticeCard>
    );
  }

  return null;
};
