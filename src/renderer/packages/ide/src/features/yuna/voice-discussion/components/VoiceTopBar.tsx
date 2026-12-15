/**
 * 语音讨论顶栏：计时器居中 + 右侧 icon 组（主持人模式 / 字幕开关 / 深度菜单触发 / 最小化 / 关闭）。
 * 全部 icon 按钮（内联 SVG + title + aria-label），不承载文字。
 */

import type { ReactElement } from 'react';
import { useI18n } from '../../i18n';
import { formatDuration } from '../utils/formatDuration';

/** 顶栏入参 */
interface VoiceTopBarProps {
  /** 已过秒数 */
  elapsedSec: number;
  /** 字幕开关状态（驱动按钮 title 与高亮态） */
  subtitleOn: boolean;
  /** 字幕开关点击 */
  onToggleSubtitle: () => void;
  /** 主持人模式开关状态（驱动按钮 title 与高亮态） */
  moderatorOn: boolean;
  /** 主持人模式切换点击 */
  onToggleModerator: () => void;
  /** 发言即打断开关状态（主持人模式开启时展示按钮） */
  interruptOn: boolean;
  /** 发言即打断切换进行中（禁用按钮防重复请求） */
  interruptPending?: boolean;
  /** 发言即打断开关切换点击 */
  onToggleInterrupt: () => void;
  /** 深度菜单开合点击 */
  onToggleDepthMenu: () => void;
  /** 最小化点击 */
  onMinimize: () => void;
  /** 关闭点击 */
  onClose: () => void;
}

/** 字幕图标 */
function SubtitleIcon(): ReactElement {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <rect x="1.5" y="3" width="13" height="10" rx="2" />
      <path d="M4 10.5h8M4.5 7.5h2M8 7.5h3.5" />
    </svg>
  );
}

/** 主持人图标（话筒前带星标的主持人形象） */
function ModeratorIcon(): ReactElement {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <rect x="5" y="1.5" width="6" height="8.5" rx="3" />
      <path d="M3 6.5a5 5 0 0 0 10 0M8 11.5V14M5.5 14h5" />
      <path d="M13 2l.7 1.3 1.3.7-1.3.7L13 6l-.7-1.3L11 4l1.3-.7z" strokeWidth="1" />
    </svg>
  );
}

/** 发言即打断图标（声波与打断竖线） */
function InterruptIcon(): ReactElement {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <path d="M2 6.5v3M4.5 4v8M7 6v4" />
      <path d="M11 2.5l3 3M14 2.5l-3 3" />
      <path d="M9.5 12.5h4" />
    </svg>
  );
}

/** 深度图标 */
function DepthIcon(): ReactElement {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <path d="M3 5h10M3 8h7M3 11h4" />
      <circle cx="12.5" cy="11" r="1.6" />
    </svg>
  );
}

/** 最小化图标 */
function MinimizeIcon(): ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" />
    </svg>
  );
}

/** 关闭图标 */
function CloseIcon(): ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </svg>
  );
}

/** 顶栏组件 */
export function VoiceTopBar({ elapsedSec, subtitleOn, onToggleSubtitle, moderatorOn, onToggleModerator, interruptOn, interruptPending = false, onToggleInterrupt, onToggleDepthMenu, onMinimize, onClose }: VoiceTopBarProps) {
  const { t } = useI18n();
  /** 字幕按钮文案（随开关状态切换） */
  const subtitleTitle = subtitleOn ? t('vc.subtitleOff') : t('vc.subtitleOn');
  /** 主持人按钮文案（随开关状态切换） */
  const moderatorTitle = moderatorOn ? t('vc.moderatorOn') : t('vc.moderatorOff');
  /** 发言即打断按钮文案（随开关状态切换） */
  const interruptTitle = interruptOn ? t('vc.interruptOn') : t('vc.interruptOff');
  return (
    <div className="ref-vc-topbar">
      <span className="ref-vc-topbar-spacer" />
      <span className="ref-vc-timer">{formatDuration(elapsedSec)}</span>
      <span className="ref-vc-topbar-spacer" />
      <div className="ref-vc-topbar-actions">
        <button
          type="button"
          className={`ref-vc-ibtn${moderatorOn ? ' is-on' : ''}`}
          title={moderatorTitle}
          aria-label={moderatorTitle}
          onClick={onToggleModerator}
        >
          <ModeratorIcon />
        </button>
        {moderatorOn ? (
          <button
            type="button"
            className={`ref-vc-ibtn${interruptOn ? ' is-on' : ''}`}
            title={interruptTitle}
            aria-label={interruptTitle}
            aria-busy={interruptPending}
            disabled={interruptPending}
            onClick={onToggleInterrupt}
          >
            <InterruptIcon />
          </button>
        ) : null}
        <button
          type="button"
          className={`ref-vc-ibtn${subtitleOn ? ' is-on' : ''}`}
          title={subtitleTitle}
          aria-label={subtitleTitle}
          onClick={onToggleSubtitle}
        >
          <SubtitleIcon />
        </button>
        <button type="button" className="ref-vc-ibtn" title={t('vc.depth')} aria-label={t('vc.depth')} onClick={onToggleDepthMenu}>
          <DepthIcon />
        </button>
        <button type="button" className="ref-vc-ibtn" title={t('vc.minimize')} aria-label={t('vc.minimize')} onClick={onMinimize}>
          <MinimizeIcon />
        </button>
        <button type="button" className="ref-vc-ibtn" title={t('vc.close')} aria-label={t('vc.close')} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
    </div>
  );
}
