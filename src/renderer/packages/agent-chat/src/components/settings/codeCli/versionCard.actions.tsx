// info 版本状态卡按钮区编排组件（升级/提示/卸载/启停/WebUI/安装按钮的可见性编排）
import { Tooltip } from 'antd';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import {
  BackgroundRetryButton,
  InstallButton,
  LaunchHintButton,
  LaunchStopButton,
  OpenWebUiButton,
  RemoveButton,
  UpgradeButton,
} from './versionCard.parts';
import { Actions, SrOnly } from './versionCard.styles';

// info 按钮区可见性标记
export interface CardActionsVisible {
  // info 是否已安装
  isInstalled: boolean;
  // info 是否可升级
  canUpgrade: boolean;
  // info 是否系统安装
  isSystemInstalled: boolean;
  // info 启动按钮不可用
  launchUnavailable: boolean;
  // info 是否运行中
  running: boolean;
  // info 后台安装中
  backgroundInstalling: boolean;
  // info 是否存在展示错误
  hasDisplayError: boolean;
  // info 是否展示 Web UI 按钮
  showOpenWebUi: boolean;
}

// info 按钮区回调集合
export interface CardActionsHandlers {
  // info 安装回调
  onInstall: (() => void) | undefined;
  // info 升级回调
  onUpgrade: ((targetVersion?: string) => void) | undefined;
  // info 卸载回调
  onRemove: (() => void) | undefined;
  // info 启动回调
  onLaunch: (() => void) | undefined;
  // info 停止回调
  onStop: (() => void) | undefined;
  // info 打开 Web UI 回调
  onOpenWebUi: (() => void) | undefined;
}

// info 按钮区忙态集合
export interface CardActionsBusyState {
  // info 安装/升级忙态
  busy: boolean;
  // info 是否安装中
  isInstalling: boolean;
  // info 是否升级中
  isUpgrading: boolean;
  // info 是否启动中
  launching: boolean;
  // info 是否停止中
  stopping: boolean;
}

// info 按钮区入参
export interface CardActionsProps {
  // info 可见性标记
  visible: CardActionsVisible;
  // info 回调集合
  handlers: CardActionsHandlers;
  // info 忙态集合
  busyState: CardActionsBusyState;
  // info 启动按钮禁用提示
  launchDisabledHint: string | undefined;
  // info 卸载阻断原因（无阻断时为 undefined）
  removeBlockReason: string | undefined;
  // info 最新版本号
  latest: string | null;
  // info 读屏提示锚点 id
  launchDisabledHintId: string;
  // info 工具名称
  toolName: string;
}

// info 版本卡按钮区（升级/提示/卸载/启停/WebUI/安装按钮的编排渲染）
export function CardActions({
  visible,
  handlers,
  busyState,
  launchDisabledHint,
  removeBlockReason,
  latest,
  launchDisabledHintId,
  toolName,
}: CardActionsProps) {
  // info 可见性标记解构
  const { isInstalled, canUpgrade, isSystemInstalled, launchUnavailable, running, backgroundInstalling, hasDisplayError, showOpenWebUi } = visible;
  // info 回调集合
  const { onInstall, onUpgrade, onRemove, onLaunch, onStop, onOpenWebUi } = handlers;
  // info 忙态集合
  const { busy, isInstalling, isUpgrading, launching, stopping } = busyState;

  return (
    <Actions>
      {isInstalled && canUpgrade && (
        // info 升级按钮（仅已安装且可升级时展示；携带面板展示的 latest 目标版本）
        <UpgradeButton isInstalling={isInstalling} isUpgrading={isUpgrading} targetVersion={latest} onUpgrade={onUpgrade} />
      )}
      {isInstalled && launchUnavailable && launchDisabledHint && (
        // info 启动不可用原因提示 icon（hover 展示；位于删除按钮左侧）
        <LaunchHintButton hint={launchDisabledHint} />
      )}
      {isInstalled && onRemove && !isSystemInstalled && (
        // info 卸载按钮（系统安装不受托管，不渲染；阻断时禁用并展示 tooltip 说明）
        <RemoveButton
          toolName={toolName}
          blockReason={removeBlockReason}
          onRemove={onRemove}
          busy={busy}
        />
      )}
      {isInstalled && (
        // info 启动/停止按钮（不可启动时置灰；tooltip 由外层 span 承载 hover）
        <Tooltip
          title={launchUnavailable && launchDisabledHint ? launchDisabledHint : undefined}
          getPopupContainer={getYunaRootPopupContainer}
        >
          <LaunchStopButton
            running={running}
            launching={launching}
            stopping={stopping}
            busy={busy}
            launchUnavailable={launchUnavailable}
            onLaunch={onLaunch}
            onStop={onStop}
          />
        </Tooltip>
      )}
      {launchUnavailable && launchDisabledHint && (
        // info 屏幕阅读器提示文案（视觉隐藏，读屏可读）
        <SrOnly id={launchDisabledHintId}>{launchDisabledHint}</SrOnly>
      )}
      {isInstalled && running && showOpenWebUi && (
        // info 打开 Web UI 按钮（DSH 运行态）
        <OpenWebUiButton onOpenWebUi={onOpenWebUi} />
      )}
      {!isInstalled && !backgroundInstalling && (
        // info 安装/重试按钮（未安装或安装失败时展示；失败后文案为重试）
        <InstallButton
          isInstalling={isInstalling}
          isUpgrading={isUpgrading}
          hasError={hasDisplayError}
          onInstall={onInstall}
        />
      )}
      {backgroundInstalling && (
        // info 后台安装中重试按钮（后端任务残留时提供；重试经后端互斥锁排队修正状态）
        <BackgroundRetryButton onInstall={onInstall} />
      )}
    </Actions>
  );
}
