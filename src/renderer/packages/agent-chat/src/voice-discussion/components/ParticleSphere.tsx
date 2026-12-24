/**
 * 粒子球：72 粒呼吸律动装饰（几何与节奏全部由 index.css 的 nth-child 规则驱动，
 * 组件只负责渲染粒子占位元素，避免任何内联几何样式）。
 */

import { useMemo } from 'react';

/** 粒子数量（与 index.css nth-child 规则数量一致） */
const PARTICLE_COUNT = 72;

/** 粒子球入参 */
interface ParticleSphereProps {
  /** 律动加强（AI 播报中等高能场景） */
  active?: boolean;
  /** 附加修饰类（尺寸/场景变体） */
  variantClass?: string;
}

/** 粒子球组件 */
export function ParticleSphere({ active = false, variantClass = '' }: ParticleSphereProps) {
  /** 粒子序号列表（固定生成，避免每次渲染重算） */
  const indexes = useMemo(() => Array.from({ length: PARTICLE_COUNT }, (_, i) => i), []);
  return (
    <div
      className={`ref-vc-sphere${active ? ' is-active' : ''}${variantClass ? ` ${variantClass}` : ''}`}
      aria-hidden="true"
    >
      {indexes.map((i) => (
        <i key={i} />
      ))}
    </div>
  );
}
