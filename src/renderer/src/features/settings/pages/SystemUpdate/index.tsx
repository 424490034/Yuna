import React from 'react';
import { Button } from 'antd';
import {
  CheckCircleOutlined,
  CloudDownloadOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  PauseCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type { AutoUpdateStatus } from './types';
import type { StatusTone } from './styles';
import {
  Eyebrow,
  HeroAction,
  HeroBody,
  HeroCard,
  HeroIllustration,
  PageHeader,
  StatusRow,
  SubTitle,
  VersionLabel,
  VersionRow,
  VersionValue,
  Wrapper,
} from './styles';
import { useSystemUpdate } from './hooks/useSystemUpdate';
import { UpdateNotice } from './components/UpdateNotice';
import { UpdateSettingsCard } from './components/UpdateSettingsCard';
import { InstallConfirmModal } from './components/InstallConfirmModal';

/** 状态色调 */
function getStatusTone(status: AutoUpdateStatus): StatusTone {
  switch (status.state) {
    case 'available':
    case 'checking':
    case 'downloading':
      return 'primary';
    case 'paused':
      return 'muted';
    case 'downloaded':
      return 'success';
    case 'error':
    case 'not-available':
      return status.state === 'not-available' && !status.reason
        ? 'success'
        : 'warning';
    default:
      return 'muted';
  }
}

/** 状态摘要文案 */
function getStatusSummary(status: AutoUpdateStatus): string {
  switch (status.state) {
    case 'checking':
      return '正在检查更新...';
    case 'available':
      return `发现新版本 v${status.info.version}`;
    case 'not-available':
      return status.reason === 'unsupported'
        ? '当前环境不支持自动更新（开发模式）'
        : '当前已是最新版本';
    case 'downloading':
      return `正在下载更新 ${status.progress.percent.toFixed(1)}%`;
    case 'paused':
      return `更新下载已暂停 ${status.progress.percent.toFixed(1)}%`;
    case 'downloaded':
      return '更新已下载完成，重启后生效';
    case 'error':
      return '最近一次更新检查失败';
    default:
      return '尚未检查更新';
  }
}

/** 状态图标 */
function getStatusIcon(status: AutoUpdateStatus): React.ReactElement {
  switch (status.state) {
    case 'checking':
      return <SyncOutlined spin />;
    case 'available':
      return <CloudDownloadOutlined />;
    case 'downloaded':
    case 'not-available':
      return <CheckCircleOutlined />;
    case 'error':
      return <ExclamationCircleOutlined />;
    case 'downloading':
      return <SyncOutlined spin />;
    case 'paused':
      return <PauseCircleOutlined />;
    default:
      return <InfoCircleOutlined />;
  }
}

/** 桌面系统更新页面：复用 IDE 真实更新链路 */
export const SystemUpdatePage = () => {
  const update = useSystemUpdate();
  const checking = update.checking || update.status.state === 'checking';
  const busy =
    checking ||
    update.downloading ||
    update.installing ||
    update.status.state === 'downloading' ||
    update.status.state === 'paused';

  return (
    <Wrapper>
      <PageHeader>
        <SubTitle>
          管理 Yuna 的软件更新，查看当前版本、发布说明并选择何时下载与重启。
        </SubTitle>
      </PageHeader>

      <HeroCard>
        <HeroIllustration
          src="img/settings/update.png"
          alt=""
          aria-hidden="true"
        />
        <HeroBody>
          <Eyebrow>Yuna 软件更新</Eyebrow>
          <VersionRow>
            <VersionLabel>当前版本</VersionLabel>
            <VersionValue>
              {update.version ? `Yuna v${update.version}` : 'Yuna'}
            </VersionValue>
          </VersionRow>
          <StatusRow
            $tone={getStatusTone(update.status)}
            role="status"
            aria-live="polite"
          >
            {getStatusIcon(update.status)}
            <span>{getStatusSummary(update.status)}</span>
          </StatusRow>
        </HeroBody>
        <HeroAction>
          <Button
            type="primary"
            size="large"
            loading={checking}
            disabled={busy}
            onClick={update.onCheck}
          >
            {checking ? '正在检查更新...' : '检查更新'}
          </Button>
        </HeroAction>
      </HeroCard>

      <UpdateNotice
        status={update.status}
        downloading={update.downloading}
        installing={update.installing}
        onDownload={update.onDownload}
        onRequestInstall={update.onRequestInstall}
      />

      <UpdateSettingsCard
        settings={update.settings}
        savingField={update.savingField}
        error={update.settingsError}
        onToggleEnabled={update.onToggleEnabled}
        onToggleDifferential={update.onToggleDifferential}
      />

      <InstallConfirmModal
        open={update.confirmOpen}
        loading={update.installing}
        onCancel={update.onCancelInstall}
        onConfirm={update.onConfirmInstall}
      />
    </Wrapper>
  );
};

export default SystemUpdatePage;
