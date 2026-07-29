import React from 'react';
import { motion } from 'framer-motion';
import type { Easing } from 'framer-motion';
import type { ControlCenterPopupPanelModel } from '../types';
import { ControlCenterQuickSettings } from './ControlCenterQuickSettings';
import { ControlCenterTopGrid } from './ControlCenterTopGrid';

type PopupLayout = {
  popupClassName: string;
  popupStyle?: React.CSSProperties;
  initial: { opacity: number; scale: number; x?: number; y?: number };
  animate: { opacity: number; scale: number; x?: number; y?: number };
  exit: { opacity: number; scale: number; x?: number; y?: number };
  transition: { duration: number; ease: Easing };
};

type ControlCenterPanelProps = {
  panel: ControlCenterPopupPanelModel;
  popupLayout: PopupLayout;
};

export const ControlCenterPanel: React.FC<ControlCenterPanelProps> = ({
  panel,
  popupLayout,
}) => (
  <motion.div
    initial={popupLayout.initial}
    animate={popupLayout.animate}
    exit={popupLayout.exit}
    transition={popupLayout.transition}
    className={`${popupLayout.popupClassName} w-80 backdrop-blur-2xl rounded-2xl shadow-2xl border p-4`}
    style={{
      ...popupLayout.popupStyle,
      backgroundColor: 'var(--theme-glass-bg)',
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
      kkOrb={panel.kkOrb}
      quickDockSync={panel.quickDockSync}
      onOpenSystem={panel.onOpenSystem}
    />
  </motion.div>
);
