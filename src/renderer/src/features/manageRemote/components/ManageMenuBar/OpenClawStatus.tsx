import React, { useMemo, useCallback } from 'react';
import openclawLogo from '../../../openclaw/assets/logo.svg';
import { useOpenClawStatus } from '../../providers';

// info Gateway 状态中文映射
const GATEWAY_STATE_LABEL: Record<string, string> = {
  starting: '启动中',
  running: '运行中',
  stopped: '停止',
  error: '错误',
  reconnecting: '重连中',
};

// info Gateway 状态颜色映射，使用主题 CSS 变量
const GATEWAY_STATE_COLOR: Record<string, string> = {
  starting: 'var(--theme-accent-yellow)',
  running: 'var(--theme-accent-green)',
  stopped: 'var(--theme-text-tertiary)',
  error: 'var(--theme-accent-red)',
  reconnecting: 'var(--theme-accent-yellow)',
};

// info Gateway 状态圆点样式映射，使用主题 CSS 变量
const GATEWAY_STATE_DOT_STYLE: Record<string, { bg: string; pulse: boolean }> =
  {
    starting: { bg: 'var(--theme-accent-yellow)', pulse: true },
    running: { bg: 'var(--theme-accent-green)', pulse: false },
    stopped: { bg: 'var(--theme-text-tertiary)', pulse: false },
    error: { bg: 'var(--theme-accent-red)', pulse: false },
    reconnecting: { bg: 'var(--theme-accent-yellow)', pulse: true },
  };

/**
 * OpenClaw 服务状态展示组件
 * 通过 manageRemote providers 获取 Gateway 状态，无 electron 依赖
 */
export const OpenClawStatus = () => {
  // info 从 manageRemote providers 获取 Gateway 状态
  const { gatewayState } = useOpenClawStatus();

  // info 状态展示信息
  const { label, iconColor, dotStyle } = useMemo(() => {
    const state = gatewayState ?? 'stopped';
    return {
      label: GATEWAY_STATE_LABEL[state] ?? '停止',
      iconColor: GATEWAY_STATE_COLOR[state] ?? GATEWAY_STATE_COLOR.stopped,
      dotStyle:
        GATEWAY_STATE_DOT_STYLE[state] ?? GATEWAY_STATE_DOT_STYLE.stopped,
    };
  }, [gatewayState]);

  // info 鼠标悬停高亮
  const handleMouseEnter = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const icon = e.currentTarget.querySelector(
        '[data-icon]',
      ) as HTMLElement | null;
      if (icon) {
        icon.style.backgroundColor = 'var(--theme-text-primary)';
      }
    },
    [],
  );

  // info 鼠标离开恢复
  const handleMouseLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const icon = e.currentTarget.querySelector(
        '[data-icon]',
      ) as HTMLElement | null;
      if (icon) {
        icon.style.backgroundColor = iconColor;
      }
    },
    [iconColor],
  );

  return (
    <div
      className="flex items-center px-2 h-full rounded transition-colors hover:bg-white/10"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      title={`OpenClaw: ${label}`}
    >
      <div
        data-icon
        style={{
          width: 16,
          height: 16,
          backgroundColor: iconColor,
          WebkitMaskImage: `url(${openclawLogo})`,
          maskImage: `url(${openclawLogo})`,
          WebkitMaskSize: 'contain',
          maskSize: 'contain',
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center',
          maskPosition: 'center',
        }}
      />
      <span
        className="rounded-full"
        style={{
          width: 6,
          height: 6,
          marginLeft: 12,
          backgroundColor: dotStyle.bg,
          animation: dotStyle.pulse
            ? 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite'
            : 'none',
        }}
      />
    </div>
  );
};
