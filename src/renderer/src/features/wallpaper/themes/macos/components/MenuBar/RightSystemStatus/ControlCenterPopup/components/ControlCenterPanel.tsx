import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bluetooth, Wifi } from '@icon-park/react';
import type { IIconProps } from '@icon-park/react/lib/runtime';
import type { ControlCenterPopupPanelModel } from '../types';
import { ControlCenterDetail } from './ControlCenterDetail';
import { ControlCenterEditMode } from './ControlCenterEditMode';
import { ControlCenterQuickSettings } from './ControlCenterQuickSettings';
import { ControlCenterTopGrid } from './ControlCenterTopGrid';

type PopupLayout = {
  popupClassName: string;
  popupStyle?: React.CSSProperties;
  initial: { opacity: number; scale: number; x?: number; y?: number };
  animate: { opacity: number; scale: number; x?: number; y?: number };
  exit: { opacity: number; scale: number; x?: number; y?: number };
  transition: unknown;
};

type ControlCenterPanelProps = {
  panel: ControlCenterPopupPanelModel;
  popupLayout: PopupLayout;
};

type DetailKey = 'wlan' | 'bluetooth';

/* info WacOS 控制中心专用动效（anim.rs:167-180）：
   cc_in：fade ease_out 250ms + scale bezier(.2,.9,.3,1) 100ms（0.95→1）；
   cc_out：220ms，scale→0.88。缩放原点 = 面板顶部 80% 宽度处（central.rs:2295-2296）。 */
const CC_INITIAL = { opacity: 0, scale: 0.95 };
const CC_ANIMATE = {
  opacity: 1,
  scale: 1,
  transition: {
    opacity: { duration: 0.25, ease: [0, 0, 0.58, 1] as const },
    scale: { duration: 0.1, ease: [0.2, 0.9, 0.3, 1] as const },
  },
};
const CC_EXIT = {
  opacity: 0,
  scale: 0.88,
  transition: { duration: 0.22, ease: [0.42, 0, 0.58, 1] as const },
};

export const ControlCenterPanel: React.FC<ControlCenterPanelProps> = ({
  panel,
  popupLayout,
}) => {
  // info WacOS 详情面板状态：来源磁贴 + key（central.rs:2533-2546）
  const [detail, setDetail] = useState<
    | {
        key: DetailKey;
        tileRect: { x: number; y: number; w: number; h: number };
      }
    | null
  >(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [bodySize, setBodySize] = useState<{ w: number; h: number } | null>(
    null,
  );

  const openDetail = (key: DetailKey, tileEl: HTMLElement) => {
    const body = bodyRef.current;
    if (!body) return;
    const bodyRect = body.getBoundingClientRect();
    const tileRect = tileEl.getBoundingClientRect();
    const size = { w: bodyRect.width, h: bodyRect.height };
    setBodySize(size);
    setDetail({
      key,
      tileRect: {
        x: tileRect.left - bodyRect.left,
        y: tileRect.top - bodyRect.top,
        w: tileRect.width,
        h: tileRect.height,
      },
    });
  };

  const detailModel =
    detail?.key === 'wlan'
      ? panel.wlan
      : detail?.key === 'bluetooth'
        ? panel.bluetooth
        : null;
  const detailTitle =
    detail?.key === 'wlan'
      ? 'Wi-Fi'
      : detail?.key === 'bluetooth'
        ? '蓝牙'
        : '';

  return (
    <motion.div
      initial={CC_INITIAL}
      animate={CC_ANIMATE}
      exit={CC_EXIT}
      className={`${popupLayout.popupClassName} w-80 backdrop-blur-2xl shadow-2xl border p-4`}
      style={{
        ...popupLayout.popupStyle,
        transformOrigin: '80% 0%',
        backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
        borderColor: 'var(--theme-glass-border)',
        color: 'var(--theme-text-primary)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div ref={bodyRef} className="relative">
        <ControlCenterEditMode>
          <ControlCenterTopGrid
            wlan={panel.wlan}
            bluetooth={panel.bluetooth}
            brightness={panel.brightness}
            volume={panel.volume}
            microphone={panel.microphone}
            onOpenDetail={openDetail}
          />

          <ControlCenterQuickSettings
            awake={panel.awake}
            monitor={panel.monitor}
            pet={panel.pet}
            quickDockSync={panel.quickDockSync}
            onOpenSystem={panel.onOpenSystem}
          />
        </ControlCenterEditMode>

        {/* info WacOS 详情展开：rect from tile → full panel（central.rs:2533-2546） */}
        <AnimatePresence>
          {detail && detailModel && bodySize ? (
            <ControlCenterDetail
              key={detail.key}
              title={detailTitle}
              model={detailModel}
              Icon={
                (detail.key === 'wlan' ? Wifi : Bluetooth) as React.FunctionComponent<IIconProps>
              }
              tileRect={detail.tileRect}
              panelSize={bodySize}
              onClose={() => setDetail(null)}
              onToggle={detailModel.onToggle}
            />
          ) : null}
        </AnimatePresence>
      </div>
    </motion.div>
  );
};
