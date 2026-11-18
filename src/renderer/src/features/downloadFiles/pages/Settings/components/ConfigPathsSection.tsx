import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import { useMessage } from '../../../../../hooks/useMessage';
import { useOpenAppFolder } from '../../../../../apis/aria2/app';
import type { AppFolderTarget } from '../../../../../../../main/utils/nodeServer/server/aria2/app/openFolder';
import {
  Actions,
  PanelSection,
  PanelTitle,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 文件路径属性 */
export interface AdvancedPathsView {
  /** 设置目录 */
  settingsFolder: string;
  /** 系统配置文件 */
  systemConfigFile: string;
  /** 用户配置文件 */
  userConfigFile: string;
  /** 引擎配置文件 */
  engineConfigFile: string;
  /** 日志目录 */
  logFolder: string;
  /** 日志文件 */
  logFile: string;
  /** 用户数据目录 */
  userDataPath: string;
}

/** 路径面板属性 */
export interface ConfigPathsSectionProps {
  /** 路径信息 */
  paths: AdvancedPathsView;
}

/**
 * 设置与配置文件位置
 * 展示真实路径并提供系统文件管理器操作
 */
export const ConfigPathsSection: React.FC<ConfigPathsSectionProps> = ({
  paths,
}: ConfigPathsSectionProps) => {
  const message = useMessage();
  const [, openFolder] = useOpenAppFolder();
  const [openingTarget, setOpeningTarget] = useState<AppFolderTarget | null>(
    null,
  );

  /** 打开指定目录 */
  const handleOpen = useCallback(
    async (target: AppFolderTarget): Promise<void> => {
      if (openingTarget) {
        return;
      }
      setOpeningTarget(target);
      try {
        const response = await openFolder({ data: { target } });
        if (response?.data?.opened) {
          message.success(t('Folder opened'));
        } else {
          message.error(response?.data?.error || t('Failed to open folder'));
        }
      } catch (error) {
        message.error(
          error instanceof Error ? error.message : t('Failed to open folder'),
        );
      } finally {
        setOpeningTarget(null);
      }
    },
    [message, openFolder, openingTarget],
  );

  /** 设置目录打开中 */
  const settingsLoading = openingTarget === 'settings';
  /** 日志目录打开中 */
  const logsLoading = openingTarget === 'logs';
  /** 用户数据目录打开中 */
  const userDataLoading = openingTarget === 'user-data';

  /** 引擎配置文件展示值 */
  const engineConfigFile = useMemo(
    () => paths.engineConfigFile || t('Not available'),
    [paths.engineConfigFile],
  );

  return (
    <PanelSection>
      <PanelTitle>{t('Settings and configuration files')}</PanelTitle>
      <StatusCard>
        <StatusLine>
          <span>{t('Settings folder')}</span>
          <span>{paths.settingsFolder}</span>
        </StatusLine>
        <StatusLine>
          <span>{t('System config file')}</span>
          <span>{paths.systemConfigFile}</span>
        </StatusLine>
        <StatusLine>
          <span>{t('User config file')}</span>
          <span>{paths.userConfigFile}</span>
        </StatusLine>
        <StatusLine>
          <span>{t('Engine config file')}</span>
          <span>{engineConfigFile}</span>
        </StatusLine>
        <StatusLine>
          <span>{t('Log folder')}</span>
          <span>{paths.logFolder}</span>
        </StatusLine>
        <StatusLine>
          <span>{t('Log file')}</span>
          <span>{paths.logFile || t('Not available')}</span>
        </StatusLine>
        <StatusLine>
          <span>{t('User data folder')}</span>
          <span>{paths.userDataPath}</span>
        </StatusLine>
      </StatusCard>
      <RowHint>
        {t(
          'These paths are managed by the application. Open the folder to inspect or back up configuration files.',
        )}
      </RowHint>
      <Actions>
        <DownloaderButton
          size="sm"
          variant="outline"
          loading={settingsLoading}
          disabled={openingTarget !== null && !settingsLoading}
          onClick={() => void handleOpen('settings')}
        >
          {t('Open settings folder')}
        </DownloaderButton>
        <DownloaderButton
          size="sm"
          variant="outline"
          loading={logsLoading}
          disabled={openingTarget !== null && !logsLoading}
          onClick={() => void handleOpen('logs')}
        >
          {t('Open log folder')}
        </DownloaderButton>
        <DownloaderButton
          size="sm"
          variant="outline"
          loading={userDataLoading}
          disabled={openingTarget !== null && !userDataLoading}
          onClick={() => void handleOpen('user-data')}
        >
          {t('Open user data folder')}
        </DownloaderButton>
      </Actions>
    </PanelSection>
  );
};
