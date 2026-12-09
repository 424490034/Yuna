/**
 * WacOS Dock Poof（烟雾消散）动效。
 *
 * 规格（dock.rs:212,2461-2478）：420ms，e=1-(1-u)²，alpha=(1-u)²；
 * 7 个烟团从图标中心向外扩散，角度 k·2π/7+0.4，
 * 扩散半径 tile(0.10+0.42e)（y×0.8），烟团半径 r_·(0.42+0.10·((k·37)%5)/4)，
 * r_ = tile(0.30+0.55e)，中央烟团 0.55×0.5。
 */
import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';

const POOF_MS = 420;

type PoofProps = {
  /** 触发键（变化时重放动画） */
  poofKey: string | number | null;
  /** 图标尺寸（tile），默认 48 */
  tile?: number;
};

const PUFF_COUNT = 7;

export const DockPoof: React.FC<PoofProps> = ({ poofKey, tile = 48 }) => {
  const show = poofKey !== null;

  // 预计算 7 个烟团轨迹（与 WacOS 常量一致）
  const puffs = React.useMemo(() => {
    return Array.from({ length: PUFF_COUNT }, (_, k) => {
      const angle = (k * 2 * Math.PI) / PUFF_COUNT + 0.4;
      const spread = tile * (0.10 + 0.42);
      const distX = Math.cos(angle) * spread;
      const distY = Math.sin(angle) * spread * 0.8;
      const sizeK = 0.42 + (0.1 * ((k * 37) % 5)) / 4;
      const rBase = tile * (0.30 + 0.55);
      let size = rBase * sizeK;
      if (k === 0) size = rBase * 0.55 * 0.5 * 2; // 中央烟团
      return { key: k, distX, distY, size };
    });
  }, [tile]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key={poofKey}
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: POOF_MS / 1000, ease: [0.33, 1, 0.68, 1] }}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 70,
          }}
        >
          {puffs.map((p) => (
            <motion.span
              key={p.key}
              initial={{ x: 0, y: 0, scale: 0.4, opacity: 0.9 }}
              animate={{ x: p.distX, y: p.distY, scale: 1.15, opacity: 0 }}
              transition={{
                duration: POOF_MS / 1000,
                ease: [0.33, 1, 0.68, 1],
              }}
              style={{
                position: 'absolute',
                width: p.size,
                height: p.size,
                borderRadius: '50%',
                background:
                  'radial-gradient(circle, rgba(255,255,255,0.85) 0%, rgba(200,200,205,0.45) 55%, rgba(160,160,165,0) 75%)',
              }}
            />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
