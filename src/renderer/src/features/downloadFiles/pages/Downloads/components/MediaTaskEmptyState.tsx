import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Actions,
  Body,
  FileIcon,
  Filename,
  Meta,
  Panel,
  PanelHeader,
  PanelTitle,
  TaskList,
  TaskRow,
  TitleRow,
} from './MediaTaskPanel.styles';

/** 媒体任务空态属性 */
export interface MediaTaskEmptyStateProps {
  /** 打开新建媒体任务入口 */
  onCreateTask: () => void;
}

/**
 * 媒体任务空态与新建入口
 * @param props 空态属性
 * @returns 空态面板
 */
export const MediaTaskEmptyState: React.FC<MediaTaskEmptyStateProps> = ({
  onCreateTask,
}: MediaTaskEmptyStateProps) => (
  <Panel data-testid="media-task-empty">
    <PanelHeader>
      <PanelTitle>{t('Media downloads')}</PanelTitle>
    </PanelHeader>
    <TaskList>
      <TaskRow>
        <FileIcon aria-hidden="true" />
        <Body>
          <TitleRow>
            <Filename>{t('No media tasks yet')}</Filename>
          </TitleRow>
          <Meta>{t('Start a media download to see progress here.')}</Meta>
        </Body>
        <Actions>
          <DownloaderButton size="xs" variant="outline" onClick={onCreateTask}>
            {t('New media task')}
          </DownloaderButton>
        </Actions>
      </TaskRow>
    </TaskList>
  </Panel>
);
