import { t } from '../../../i18n';
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useGetAppInfo,
  useOpenAppFolder,
  useOpenExternalLink,
} from '../../../../../apis/aria2/app';
import type { AppFolderTarget } from '../../../../../../../main/utils/nodeServer/server/aria2/app/openFolder';
import {
  Actions,
  PanelBody,
  PanelSection,
  PanelTitle,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 关于信息行 */
const AboutRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};

  & > span:last-child {
    color: var(--dl-muted-foreground);
    text-align: right;
    word-break: break-all;
  }
`;

/** 链接操作区 */
const LinkActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

/** 关于内容属性 */
export interface AboutContentProps {
  /** 引擎版本 */
  engineVersion: string;
}

/**
 * 关于信息
 * 展示应用版本、构建信息、许可证、实际路径与已定义的资源链接
 */
export const AboutContent: React.FC<AboutContentProps> = ({
  engineVersion,
}: AboutContentProps) => {
  const message = useMessage();
  const [infoResult] = useGetAppInfo();
  const [, openFolder] = useOpenAppFolder();
  const [, openExternal] = useOpenExternalLink();
  const info = infoResult.data;
  const [openingTarget, setOpeningTarget] = useState<AppFolderTarget | null>(
    null,
  );
  const [openingLink, setOpeningLink] = useState('');

  /** 打开应用目录 */
  const handleOpenFolder = useCallback(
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

  /** 打开资源链接 */
  const handleOpenLink = useCallback(
    async (url: string): Promise<void> => {
      if (openingLink) {
        return;
      }
      setOpeningLink(url);
      try {
        const response = await openExternal({ data: { url } });
        if (!response?.data?.opened) {
          message.error(response?.data?.error || t('Failed to open link'));
        }
      } catch (error) {
        message.error(
          error instanceof Error ? error.message : t('Failed to open link'),
        );
      } finally {
        setOpeningLink('');
      }
    },
    [message, openExternal, openingLink],
  );

  if (!info) {
    return (
      <PanelBody>
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t('Loading application information...')}
          </span>
        </StatusLine>
      </PanelBody>
    );
  }

  /** 资源链接条目 */
  const links = [
    { key: 'homepage', label: t('Project homepage'), url: info.links.homepage },
    { key: 'repository', label: t('Repository'), url: info.links.repository },
    { key: 'issues', label: t('Issues'), url: info.links.issues },
  ].filter((item): item is { key: string; label: string; url: string } =>
    Boolean(item.url),
  );

  return (
    <PanelBody>
      <PanelSection>
        <PanelTitle>{t('About this application')}</PanelTitle>
        <AboutRow>
          <span>{t('Application')}</span>
          <span>{info.name || '—'}</span>
        </AboutRow>
        <AboutRow>
          <span>{t('Version')}</span>
          <span>{info.version || '—'}</span>
        </AboutRow>
        <AboutRow>
          <span>{t('Engine version')}</span>
          <span>Aria2 {engineVersion || '—'}</span>
        </AboutRow>
        <AboutRow>
          <span>{t('Release channel')}</span>
          <span>{info.channel || '—'}</span>
        </AboutRow>
        <AboutRow>
          <span>{t('Build commit')}</span>
          <span>{info.commit || t('Not available')}</span>
        </AboutRow>
        <AboutRow>
          <span>{t('License')}</span>
          <span>{info.license || '—'}</span>
        </AboutRow>
      </PanelSection>
      <PanelSection>
        <PanelTitle>{t('Local data')}</PanelTitle>
        <StatusCard>
          <StatusLine>
            <span>{t('Log folder')}</span>
            <span>{info.paths.logFolder}</span>
          </StatusLine>
          <StatusLine>
            <span>{t('Log file')}</span>
            <span>{info.paths.logFile || t('Not available')}</span>
          </StatusLine>
          <StatusLine>
            <span>{t('User data folder')}</span>
            <span>{info.paths.userDataPath}</span>
          </StatusLine>
        </StatusCard>
        <RowHint>
          {t(
            'Logs and user data stay on this device. Open the folders to inspect them when reporting a problem.',
          )}
        </RowHint>
        <Actions>
          <DownloaderButton
            size="sm"
            variant="outline"
            loading={openingTarget === 'logs'}
            disabled={openingTarget !== null && openingTarget !== 'logs'}
            onClick={() => void handleOpenFolder('logs')}
          >
            {t('Open log folder')}
          </DownloaderButton>
          <DownloaderButton
            size="sm"
            variant="outline"
            loading={openingTarget === 'user-data'}
            disabled={
              openingTarget !== null && openingTarget !== 'user-data'
            }
            onClick={() => void handleOpenFolder('user-data')}
          >
            {t('Open user data folder')}
          </DownloaderButton>
        </Actions>
      </PanelSection>
      {links.length > 0 ? (
        <PanelSection>
          <PanelTitle>{t('Project links')}</PanelTitle>
          <LinkActions>
            {links.map((link) => (
              <DownloaderButton
                key={link.key}
                size="sm"
                variant="link"
                loading={openingLink === link.url}
                disabled={Boolean(openingLink) && openingLink !== link.url}
                onClick={() => void handleOpenLink(link.url)}
              >
                {link.label}
              </DownloaderButton>
            ))}
          </LinkActions>
        </PanelSection>
      ) : null}
    </PanelBody>
  );
};
