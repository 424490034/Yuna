import React from 'react';
import { motion } from 'framer-motion';
import type { Transition } from 'framer-motion';
import type { ControlCenterPopupPanelModel } from '../types';
import { ControlCenterQuickSettings } from './ControlCenterQuickSettings';
import { ControlCenterTopGrid } from './ControlCenterTopGrid';

type PopupLayout = {
  popupClassName: string;
  popupStyle?: React.CSSProperties;
  initial: { opacity: number; scale: number; x?: number; y?: number };
  animate: { opacity: number; scale: number; x?: number; y?: number };
  exit: { opacity: number; scale: number; x?: number; y?: number };
  transition: Transition;
  updateAnchorRect?: () => void;
};

type ControlCenterPanelProps = {
  panel: ControlCenterPopupPanelModel;
  popupLayout: PopupLayout;
};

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
}) => (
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
    <ControlCenterTopGrid
      wlan={panel.wlan}
      bluetooth={panel.bluetooth}
      brightness={panel.brightness}
      volume={panel.volume}
      microphone={panel.microphone}
    />

    <ControlCenterQuickSettings
      awake={panel.awake}
      monitor={panel.monitor}
      pet={panel.pet}
      quickDockSync={panel.quickDockSync}
      onOpenSystem={panel.onOpenSystem}
    />
  </motion.div>
);
