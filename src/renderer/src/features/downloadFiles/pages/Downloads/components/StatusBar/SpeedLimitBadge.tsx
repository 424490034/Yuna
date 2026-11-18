import { t } from '../../../../i18n';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Gauge, Sparkles } from 'lucide-react';
import type { TurtleState } from '../../../../../../apis/aria2/speedLimit';
import { DownloaderPopover } from '../../../../components/ui/Menu';
import { Spinner } from '../../../../components/ui/Feedback';
import { formatBytes } from '../../utils';
import { BadgeTrigger } from './BadgeTrigger';
import { BadgeButton, SpeedText } from './styles';
import {
  SpeedLimitCurrent,
  SpeedLimitError,
  SpeedLimitMenu,
  SpeedLimitMenuItem,
  SpeedLimitMenuTitle,
  SpeedLimitModeText,
} from './SpeedLimitMenu.styles';

/** 限速档位顺序 */
const MODES: TurtleState[] = ['off', 'on', 'auto'];

/** 限速徽标属性 */
export interface SpeedLimitBadgeProps {
  /** 下载限速（字节/秒） */
  downloadLimit: number | null;
  /** 上传限速（字节/秒） */
  uploadLimit: number | null;
  /** 打开限速控制（无档位菜单时的回退行为） */
  onOpen?: () => void;
  /** 当前低速档位 */
  mode?: TurtleState;
  /** 正在切换的档位 */
  pendingMode?: TurtleState | null;
  /** 切换失败信息 */
  error?: string | null;
  /** 切换低速档位 */
  onSelectMode?: (mode: TurtleState) => void | Promise<void>;
}

/**
 * 格式化限速数值
 * @param value 字节/秒
 * @returns 可读文本
 */
const formatLimit = (value: number): string =>
  value > 0 ? `${formatBytes(value, 1)}/s` : t('Unlimited');

/**
 * 读取档位名称
 * @param mode 档位
 * @returns 档位名称
 */
const modeLabel = (mode: TurtleState): string => {
  if (mode === 'on') {
    return t('Low speed');
  }
  if (mode === 'auto') {
    return t('Auto');
  }
  return t('Regular');
};

/**
 * 渲染档位图标
 * @param mode 档位
 * @returns 图标元素
 */
const renderModeIcon = (mode: TurtleState): React.ReactNode => {
  if (mode === 'on') {
    return <Activity aria-hidden="true" />;
  }
  if (mode === 'auto') {
    return <Sparkles aria-hidden="true" />;
  }
  return <Gauge aria-hidden="true" />;
};

/**
 * 下载限速徽标
 * 直接读取实时全局配置，缺失时显示未知
 * 支持就地打开档位菜单并切换 Regular / Low speed / Auto
 * @param props 徽标属性
 * @returns 徽标元素
 */
export const SpeedLimitBadge: React.FC<SpeedLimitBadgeProps> = ({
  downloadLimit,
  uploadLimit,
  onOpen,
  mode,
  pendingMode,
  error,
  onSelectMode,
}: SpeedLimitBadgeProps) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const itemRefs = useRef<Record<TurtleState, HTMLButtonElement | null>>({
    off: null,
    on: null,
    auto: null,
  });
  const currentMode: TurtleState = mode ?? 'off';
  const pending = pendingMode ?? null;
  const interactive = Boolean(onSelectMode);
  const known = downloadLimit !== null && uploadLimit !== null;
  const unlimited = known && downloadLimit === 0 && uploadLimit === 0;

  // 打开菜单后聚焦当前档位，便于键盘操作
  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    itemRefs.current[currentMode]?.focus();
  }, [currentMode, menuOpen]);

  // 选择档位并关闭菜单
  const handleSelect = useCallback(
    (nextMode: TurtleState) => {
      if (!interactive || pending !== null) {
        return;
      }
      setMenuOpen(false);
      if (nextMode === currentMode) {
        return;
      }
      void onSelectMode?.(nextMode);
    },
    [currentMode, interactive, onSelectMode, pending],
  );

  // 档位按钮的键盘选择
  const handleItemKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, nextMode: TurtleState) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      handleSelect(nextMode);
    },
    [handleSelect],
  );

  // 回车与空格切换菜单
  const handleTriggerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      setMenuOpen((open) => !open);
    },
    [],
  );

  // 徽标展示内容
  const badgeContent = (
    <>
      {pending !== null ? (
        <Spinner $size={12} aria-label={t('Loading')} />
      ) : (
        renderModeIcon(currentMode)
      )}
      {!known ? (
        <span>{t('Limit unknown')}</span>
      ) : unlimited ? (
        <span>{t('No limit')}</span>
      ) : (
        <>
          {currentMode === 'off' ? null : (
            <SpeedLimitModeText>{modeLabel(currentMode)}</SpeedLimitModeText>
          )}
          <SpeedText>
            {t('Limit ↓')}
            {formatLimit(downloadLimit)} ↑{formatLimit(uploadLimit)}
          </SpeedText>
        </>
      )}
    </>
  );

  if (!interactive) {
    return (
      <BadgeTrigger
        title={t('Global download limit')}
        actionLabel={t('Open speed limit controls')}
        onClick={onOpen}
      >
        {badgeContent}
      </BadgeTrigger>
    );
  }

  const label = t('Open speed limit controls');

  // 档位菜单内容
  const menu = (
    <SpeedLimitMenu role="menu" aria-label={t('Speed limit mode')}>
      <SpeedLimitMenuTitle>{t('Speed limit mode')}</SpeedLimitMenuTitle>
      {error ? <SpeedLimitError role="alert">{error}</SpeedLimitError> : null}
      {MODES.map((item) => (
        <SpeedLimitMenuItem
          key={item}
          ref={(node) => {
            itemRefs.current[item] = node;
          }}
          type="button"
          role="menuitem"
          $active={item === currentMode}
          aria-current={item === currentMode ? 'true' : undefined}
          aria-disabled={pending !== null}
          disabled={pending !== null}
          onClick={() => handleSelect(item)}
          onKeyDown={(event) => handleItemKeyDown(event, item)}
        >
          {pending === item ? (
            <Spinner $size={12} aria-label={t('Loading')} />
          ) : (
            renderModeIcon(item)
          )}
          <span>{modeLabel(item)}</span>
          {pending === null && item === currentMode ? (
            <SpeedLimitCurrent>{t('Currently active')}</SpeedLimitCurrent>
          ) : null}
        </SpeedLimitMenuItem>
      ))}
    </SpeedLimitMenu>
  );

  return (
    <DownloaderPopover
      open={menuOpen}
      onOpenChange={setMenuOpen}
      align="start"
      trigger={
        <BadgeButton
          type="button"
          title={error ? `${label}: ${error}` : label}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-busy={pending !== null}
          onKeyDown={handleTriggerKeyDown}
        >
          {badgeContent}
        </BadgeButton>
      }
      content={menu}
    />
  );
};
