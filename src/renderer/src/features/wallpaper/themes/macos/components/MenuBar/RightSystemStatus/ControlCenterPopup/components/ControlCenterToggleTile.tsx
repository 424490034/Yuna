import React from 'react';
import { motion } from 'framer-motion';
import type { IIconProps } from '@icon-park/react/lib/runtime';
import { IconPack } from '../../../../../../../../../components/Icon';
import { Spinner } from '../../../../../../../../../components/Spinner';

type ControlCenterToggleTileProps = {
  enabled: boolean;
  text: string;
  loading: boolean;
  label: string;
  Icon: React.FunctionComponent<IIconProps>;
  onClick: () => void;
};

/* info WacOS 控制中心磁贴（central.rs:1413-1421）：
   磁贴底 rgba(255,255,255,.55)亮 / .09暗，开 = tile-on 白，圆角 12 */
export const ControlCenterToggleTile: React.FC<ControlCenterToggleTileProps> = ({
  enabled,
  text,
  loading,
  label,
  Icon,
  onClick,
}) => (
  <Spinner loading={loading} style={{ height: '100%' }}>
    <motion.div
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97, transition: { type: 'spring' as const, stiffness: 158, damping: 21 } }}
      className="p-4 flex flex-col items-center justify-center cursor-pointer h-full"
      style={{
        borderRadius: 'var(--wacos-cc-tile-radius)',
        background: enabled ? 'var(--wacos-cc-tile-on)' : 'var(--wacos-cc-tile)',
        border: '1px solid var(--wacos-cc-tile-line)',
        color: enabled ? '#1d1d1f' : 'var(--wacos-text-primary)',
        transition: 'background 150ms ease',
      }}
      onClick={onClick}
    >
      <IconPack
        Comp={Icon}
        size={24}
        color={enabled ? '#1d1d1f' : 'var(--wacos-text-primary)'}
        className="mb-2"
      />
      <span
        className="text-xs font-medium"
        style={{
          color: enabled ? '#1d1d1f' : 'var(--wacos-text-primary)',
        }}
      >
        {label}
      </span>
      <span
        className="text-xs"
        style={{
          color: enabled
            ? 'rgba(0,0,0,0.5)'
            : 'var(--wacos-text-secondary)',
        }}
      >
        {text}
      </span>
    </motion.div>
  </Spinner>
);
