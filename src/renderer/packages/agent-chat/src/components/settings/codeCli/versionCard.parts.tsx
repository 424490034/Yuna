// info 版本状态卡动作按钮子组件（从主卡拆出保证单文件行数达标；进度/错误行拆至 versionCard.rows.tsx）
import { Button, Tooltip } from 'antd';
import {
  ArrowUpOutlined,
  CaretRightOutlined,
  DeleteOutlined,
  DesktopOutlined,
  DownloadOutlined,
  InfoCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { LaunchBtnWrap } from './versionCard.styles';

// info 升级按钮入参
interface UpgradeButtonProps {
  // info 是否安装中（忙时禁用）
  isInstalling: boolean;
  // info 是否升级中（loading + 文案切换）
  isUpgrading: boolean;
  // info 目标版本号
  targetVersion: string | null;
  // info 升级回调
  onUpgrade: ((targetVersion?: string) => void) | undefined;
}

// info 升级按钮（携带面板展示的 latest 目标版本）
export function UpgradeButton({ isInstalling, isUpgrading, targetVersion, onUpgrade }: UpgradeButtonProps) {
  // info 组件可见文案
  const { t } = useI18n();

  return (
    <Button
      size="small"
      icon={<ArrowUpOutlined />}
      onClick={() => onUpgrade?.(targetVersion ?? undefined)}
      disabled={isInstalling || isUpgrading}
    >
      {isUpgrading ? t('settings.codeCli.version.upgrading') : t('settings.codeCli.version.upgrade')}
    </Button>
  );
}

// info 启动提示图标按钮入参
interface LaunchHintButtonProps {
  // info 提示文案
  hint: string;
}

// info 启动不可用原因提示 icon 按钮（hover 展示 tooltip）
export function LaunchHintButton({ hint }: LaunchHintButtonProps) {
  // info 组件可见文案
  const { t } = useI18n();

  return (
    <Tooltip title={hint} getPopupContainer={getYunaRootPopupContainer}>
      <Button
        type="text"
        size="small"
        icon={<InfoCircleOutlined />}
        aria-label={t('settings.codeCli.version.launchHintAria', { hint })}
      />
    </Tooltip>
  );
}

// info 卸载按钮入参
interface RemoveButtonProps {
  // info 工具名称（aria-label/title 使用）
  toolName: string;
  // info 卸载阻断原因（存在时禁用并展示）
  blockReason: string | undefined;
  // info 卸载回调
  onRemove: (() => void) | undefined;
  // info 安装/升级忙态（忙时禁用）
  busy: boolean;
}

// info 卸载按钮（阻断时禁用并展示 tooltip 说明）
export function RemoveButton({ toolName, blockReason, onRemove, busy }: RemoveButtonProps) {
  // info 组件可见文案
  const { t } = useI18n();
  // info 卸载文案（含工具名，aria 与 title 共用）
  const uninstallLabel = t('settings.codeCli.version.uninstallWithName', { tool: toolName });

  return (
    <Tooltip title={blockReason} getPopupContainer={getYunaRootPopupContainer}>
      <Button
        type="text"
        size="small"
        danger
        icon={<DeleteOutlined />}
        onClick={onRemove}
        disabled={busy || !!blockReason}
        aria-label={uninstallLabel}
        title={blockReason ?? uninstallLabel}
      />
    </Tooltip>
  );
}

// info 启动/停止按钮入参
interface LaunchStopButtonProps {
  // info 是否运行中（决定文案/图标/回调）
  running: boolean;
  // info 是否启动中
  launching: boolean;
  // info 是否停止中
  stopping: boolean;
  // info 安装/升级忙态（忙时禁用）
  busy: boolean;
  // info 启动按钮不可用（未运行且不可启动）
  launchUnavailable: boolean;
  // info 启动回调
  onLaunch: (() => void) | undefined;
  // info 停止回调
  onStop: (() => void) | undefined;
}

// info 启动/停止按钮（外层 span 承载 disabled 态 tooltip hover）
export function LaunchStopButton({
  running,
  launching,
  stopping,
  busy,
  launchUnavailable,
  onLaunch,
  onStop,
}: LaunchStopButtonProps) {
  // info 组件可见文案
  const { t } = useI18n();

  return (
    <LaunchBtnWrap>
      <Button
        size="small"
        type={running ? 'default' : 'primary'}
        icon={running ? <StopOutlined /> : <CaretRightOutlined />}
        onClick={running ? onStop : onLaunch}
        loading={running ? stopping : launching}
        disabled={busy || launchUnavailable}
      >
        {running ? t('settings.codeCli.version.stop') : t('settings.codeCli.version.launch')}
      </Button>
    </LaunchBtnWrap>
  );
}

// info 打开 Web UI 按钮入参
interface OpenWebUiButtonProps {
  // info 打开回调
  onOpenWebUi: (() => void) | undefined;
}

// info 打开 Web UI 按钮（DSH 运行态）
export function OpenWebUiButton({ onOpenWebUi }: OpenWebUiButtonProps) {
  // info 组件可见文案
  const { t } = useI18n();

  return (
    <Button size="small" icon={<DesktopOutlined />} onClick={onOpenWebUi}>
      {t('settings.codeCli.version.openWebUi')}
    </Button>
  );
}

// info 安装/重试按钮入参
interface InstallButtonProps {
  // info 是否安装中（loading 态）
  isInstalling: boolean;
  // info 是否升级中（忙时禁用）
  isUpgrading: boolean;
  // info 展示错误（失败后文案为重试）
  hasError: boolean;
  // info 安装回调
  onInstall: (() => void) | undefined;
}

// info 安装/重试按钮（未安装或安装失败时展示）
export function InstallButton({ isInstalling, isUpgrading, hasError, onInstall }: InstallButtonProps) {
  // info 组件可见文案
  const { t } = useI18n();

  return (
    <Button
      type="primary"
      size="small"
      icon={<DownloadOutlined />}
      onClick={onInstall}
      loading={isInstalling}
      disabled={isUpgrading}
    >
      {hasError ? t('settings.codeCli.version.retry') : t('settings.codeCli.version.install')}
    </Button>
  );
}

// info 后台安装重试按钮入参
interface BackgroundRetryButtonProps {
  // info 安装回调
  onInstall: (() => void) | undefined;
}

// info 后台安装中重试按钮（后端任务残留时提供；重试经后端互斥锁排队修正状态）
export function BackgroundRetryButton({ onInstall }: BackgroundRetryButtonProps) {
  // info 组件可见文案
  const { t } = useI18n();

  return (
    <Button type="primary" size="small" icon={<DownloadOutlined />} onClick={onInstall}>
      {t('settings.codeCli.version.retry')}
    </Button>
  );
}
