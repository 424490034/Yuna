import React from 'react';
import { motion } from 'framer-motion';
import type { IIconProps } from '@icon-park/react/lib/runtime';
import { IconPack } from '../../../../../../../../../components/Icon';
import type { ControlCenterToggleModel } from '../types';

type ControlCenterDetailProps = {
  title: string;
  model: ControlCenterToggleModel;
  /** info 磁贴同款图标（详情主开关行圆标） */
  Icon: React.FunctionComponent<IIconProps>;
  /** info 来源磁贴 rect（相对 CC 面板容器），展开动画起点 */
  tileRect: { x: number; y: number; w: number; h: number };
  /** info 面板内容尺寸（w×h） */
  panelSize: { w: number; h: number };
  onClose: () => void;
  onToggle: () => void;
};

/* info WacOS CC 详情面板（central.rs:2533-2600）：
   rect from tile → full panel（radius 26）：
   - 宽 spring(0.22,0.92) → stiffness 815.7 / damping 52.55（central.rs:2533）
   - 高 spring(0.07,0.95) → stiffness 8056.8 / damping 170.5（central.rs:2539）
   - 内容 fade clamp((e-0.35)/0.65)（central.rs:2545-2546）
   - 标题 16pt bold top+10…34（central.rs:2548-2555）
   - 开关 54×24 radius 12、knob 36×20 radius 10（central.rs:2556-2563）
   - DET_TOP=44、DET_ROW=32、DET_SEP=11；行图标圆 r=13 at l+13、label 13pt at l+34 */
const DETAIL_SPRING_W = {
  type: 'spring' as const,
  stiffness: 815.7,
  damping: 52.55,
  mass: 1,
};
const DETAIL_SPRING_H = {
  type: 'spring' as const,
  stiffness: 8056.8,
  damping: 170.5,
  mass: 1,
};

/** info 面板内容进度 → 内容透明度 clamp((e-0.35)/0.65)（central.rs:2545-2546）。
    framer 无宽度进度回调，用等价时间映射：宽 spring 约在 55% 时间达到 e=0.35 */
const useContentFade = (open: boolean) => {
  const [fade, setFade] = React.useState(0);
  React.useEffect(() => {
    if (!open) {
      setFade(0);
      return undefined;
    }
    let raf = 0;
    const start = performance.now();
    /* 宽 spring(0.22,0.92) 的解析进度：ζ=0.92 近临界，取 e(t) ≈ 1-(1+wt)·e^(-wt) 采样 */
    const w = (2 * Math.PI) / 0.22;
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      const e = 1 - (1 + w * t) * Math.exp(-w * t);
      setFade(Math.min(1, Math.max(0, (e - 0.35) / 0.65)));
      if (e < 0.999) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]);
  return fade;
};

export const ControlCenterDetail: React.FC<ControlCenterDetailProps> = ({
  title,
  model,
  Icon,
  tileRect,
  panelSize,
  onClose,
  onToggle,
}) => {
  const open = true;
  const fade = useContentFade(open);
  const rowTop = 44; // DET_TOP（central.rs:79-83）
  const rowH = 32; // DET_ROW
  const rowSep = 11; // DET_SEP
  const rows = model.devices ?? [];

  return (
    <motion.div
      className="absolute overflow-hidden"
      style={{
        borderRadius: 26,
        background: 'var(--theme-glass-bg)',
        backdropFilter: 'blur(32px) saturate(1.65)',
        WebkitBackdropFilter: 'blur(32px) saturate(1.65)',
        border: '1px solid var(--theme-glass-border)',
        boxShadow: 'var(--wacos-shadow-popup)',
        zIndex: 20,
      }}
      initial={{
        x: tileRect.x,
        y: tileRect.y,
        width: tileRect.w,
        height: tileRect.h,
        opacity: 1,
      }}
      animate={{
        /* info 全宽面板：left 8 … right 300（面板内容区全宽），高 = 面板高（central.rs:2534-2544） */
        x: 0,
        y: 0,
        width: panelSize.w,
        height: Math.max(panelSize.h, rowTop + rows.length * (rowH + rowSep) + 44),
        opacity: 1,
      }}
      exit={{
        x: tileRect.x,
        y: tileRect.y,
        width: tileRect.w,
        height: tileRect.h,
        opacity: 0,
        transition: {
          width: DETAIL_SPRING_W,
          height: DETAIL_SPRING_H,
          x: DETAIL_SPRING_W,
          y: DETAIL_SPRING_H,
          opacity: { duration: 0.15, ease: [0.45, 0, 0.55, 1] as const },
        },
      }}
      transition={{
        width: DETAIL_SPRING_W,
        height: DETAIL_SPRING_H,
        x: DETAIL_SPRING_W,
        y: DETAIL_SPRING_H,
      }}
    >
      {/* 内容层：fade 随宽度进度 */}
      <div
        className="absolute inset-0 px-4"
        style={{ opacity: fade, pointerEvents: fade > 0.6 ? 'auto' : 'none' }}
      >
        {/* 标题 16pt bold top+10…34 + 返回 */}
        <div
          className="flex items-center justify-between"
          style={{ height: 44, fontSize: 16, fontWeight: 700 }}
        >
          <span>{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center rounded-full"
            style={{ width: 24, height: 24, cursor: 'pointer', color: 'var(--theme-text-secondary)' }}
            aria-label="返回"
          >
            ‹
          </button>
        </div>

        {/* 主开关行：图标圆 r13 + label 13pt + 开关 54×24（central.rs:2556-2582） */}
        <div
          className="flex items-center justify-between"
          style={{ height: rowH, marginBottom: rowSep }}
        >
          <div className="flex items-center" style={{ gap: 8 }}>
            <div
              className="flex items-center justify-center rounded-full"
              style={{
                width: 26,
                height: 26,
                background: model.enabled
                  ? 'var(--wacos-accent)'
                  : 'var(--wacos-cc-tile)',
                color: '#fff',
              }}
            >
              <IconPack Comp={Icon} size={13} color="currentColor" />
            </div>
            <span style={{ fontSize: 13 }}>{model.enabled ? '已开启' : '已关闭'}</span>
          </div>
          {/* 开关 54×24 radius 12、knob 36×20 radius 10（central.rs:2556-2563） */}
          <button
            type="button"
            onClick={onToggle}
            className="relative"
            style={{
              width: 54,
              height: 24,
              borderRadius: 12,
              border: 'none',
              cursor: 'pointer',
              background: model.enabled
                ? 'var(--wacos-accent)'
                : 'var(--wacos-cc-tile-off)',
              transition: 'background 150ms ease',
            }}
            aria-label={model.enabled ? '关闭' : '开启'}
          >
            <span
              className="absolute top-1/2"
              style={{
                width: 36,
                height: 20,
                borderRadius: 10,
                background: '#fff',
                boxShadow: '0 0.5px 1px rgba(0,0,0,0.2)',
                transform: `translate(${model.enabled ? 16 : 2}px, -50%)`,
                transition: 'transform 150ms ease',
              }}
            />
          </button>
        </div>

        {/* 设备行：圆图标 r13 + label 13pt（central.rs:2571-2582）；空列表显示占位 */}
        {rows.length > 0 ? (
          rows.map((d, i) => (
            <div
              key={`${d.name}-${i}`}
              className="flex items-center"
              style={{ height: rowH, gap: 8 }}
            >
              <div
                className="flex items-center justify-center rounded-full"
                style={{
                  width: 26,
                  height: 26,
                  background: 'var(--wacos-cc-tile)',
                  color: 'var(--theme-text-secondary)',
                }}
              >
                <IconPack Comp={Icon} size={12} color="currentColor" />
              </div>
              <span
                style={{
                  fontSize: 13,
                  color: d.connected
                    ? 'var(--theme-text-primary)'
                    : 'var(--theme-text-secondary)',
                }}
              >
                {d.name}
              </span>
            </div>
          ))
        ) : (
          <div
            style={{
              fontSize: 12,
              color: 'var(--theme-text-secondary)',
              height: rowH,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            暂无设备
          </div>
        )}
      </div>
    </motion.div>
  );
};
