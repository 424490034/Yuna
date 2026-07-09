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
      whileHover={{ scale: 1.05 }}
      className={`rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer transition-colors h-full ${
        enabled ? 'bg-blue-500 text-white' : 'bg-white/10 hover:bg-white/20'
      }`}
      onClick={onClick}
    >
      <IconPack
        Comp={Icon}
        size={24}
        color={enabled ? 'white' : 'var(--theme-text-primary)'}
        className="mb-2"
      />
      <span
        className="text-xs font-medium"
        style={{
          color: enabled ? 'white' : 'var(--theme-text-primary)',
        }}
      >
        {label}
      </span>
      <span
        className="text-xs"
        style={{
          color: enabled ? 'rgba(255,255,255,0.6)' : 'var(--theme-text-secondary)',
        }}
      >
        {text}
      </span>
    </motion.div>
  </Spinner>
);

