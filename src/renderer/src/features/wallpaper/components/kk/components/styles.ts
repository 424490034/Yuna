import styled, { keyframes } from 'styled-components';

/** 流体旋转动画 */
const fluidSpin = keyframes`
  0% {
    transform: rotate(0deg) scale(1);
  }
  50% {
    transform: rotate(180deg) scale(1.08);
  }
  100% {
    transform: rotate(360deg) scale(1);
  }
`;

/** 流体反向旋转动画 */
const fluidSpinReverse = keyframes`
  0% {
    transform: rotate(360deg) scale(1);
  }
  50% {
    transform: rotate(180deg) scale(1.08);
  }
  100% {
    transform: rotate(0deg) scale(1);
  }
`;

/** 气泡上升动画 */
const bubbleRise = keyframes`
  0% {
    opacity: 0;
    transform: translateY(0) scale(0.5);
  }
  20% {
    opacity: 0.7;
  }
  80% {
    opacity: 0.5;
  }
  100% {
    opacity: 0;
    transform: translateY(-30px) scale(1);
  }
`;

/** 挤压动画 */
const squish = keyframes`
  0% {
    transform: scale(1, 1);
  }
  30% {
    transform: scale(0.85, 1.15);
  }
  50% {
    transform: scale(1.1, 0.9);
  }
  70% {
    transform: scale(0.95, 1.05);
  }
  100% {
    transform: scale(1, 1);
  }
`;

/** 深呼吸动画 */
const deepBreath = keyframes`
  0% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.02);
  }
  100% {
    transform: scale(1);
  }
`;

/** 眨眼动画 */
const blink = keyframes`
  0% {
    transform: scaleY(1, 1);
  }
  50% {
    transform: scaleY(1, 0.1);
  }
  100% {
    transform: scaleY(1, 1);
  }
`;

/** 腮红动画 */
const blushFade = keyframes`
  0% {
    opacity: 0;
  }
  50% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
`;

/** 粒子爆炸动画 */
const particleBurst = keyframes`
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(0);
  }
  50% {
    opacity: 0.8;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(1.5);
  }
`;

/** 主容器样式 */
export const Container = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
`;

/** 球体包装器样式 */
export const OrbWrapper = styled.div<{ $brightness?: number }>`
  width: 67px;
  height: 67px;
  position: relative;
  cursor: grab;
  will-change: transform;
  transition: filter 0.25s ease;
  filter: brightness(${({ $brightness }) => $brightness ?? 1});
`;

/** 流体内层容器 */
export const FluidInnerContainer = styled.div`
  position: absolute;
  top: 3px;
  left: 3px;
  right: 3px;
  bottom: 3px;
  border-radius: 50%;
  overflow: hidden;
  z-index: 1;
  transition: filter 0.4s ease;
`;

/** 流体层 */
export const FluidBlob = styled.div<{ $animationDuration: string; $opacity: number }>`
  position: absolute;
  width: 130%;
  height: 130%;
  top: -15%;
  left: -15%;
  border-radius: 50%;
  animation: ${fluidSpin} ${({ $animationDuration }) => $animationDuration} linear infinite;
  opacity: ${({ $opacity }) => $opacity};
`;

/** 流体层2 */
export const FluidBlobSecondary = styled.div`
  position: absolute;
  width: 110%;
  height: 110%;
  top: -5%;
  left: -5%;
  border-radius: 50%;
  animation: ${fluidSpinReverse} 12s linear infinite;
`;

/** 玻璃外壳 */
export const GlassShell = styled.div<{ $glow: string }>`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  z-index: 2;
  background: radial-gradient(circle at 30% 30%, rgba(255,255,255,0.12), rgba(255,255,255,0.03));
  border: 1px solid rgba(255,255,255,0.25);
  transition: box-shadow 1.0s cubic-bezier(0.4, 0.0, 0.2, 1), border 1.0s cubic-bezier(0.4, 0.0, 0.2, 1);
  box-shadow: inset -2px -2px 8px rgba(255,255,255,0.08), 
              inset 2px 2px 8px rgba(255,255,255,0.35),
              ${({ $glow }) => $glow};
`;

/** 高光 */
export const Highlight = styled.div`
  position: absolute;
  border-radius: 50%;
  background: rgba(255,255,255,0.55);
  filter: blur(1px);
  transform: rotate(-40deg);
  transition: opacity 1.0s cubic-bezier(0.4, 0.0, 0.2, 1);
`;

/** 底部高光 */
export const BottomHighlight = styled.div`
  position: absolute;
  border-radius: 50%;
  background: rgba(255,255,255,0.2);
  filter: blur(1px);
  transform: rotate(25deg);
  transition: opacity 1.0s cubic-bezier(0.4, 0.0, 0.2, 1);
`;

/** 眼睛容器 */
export const EyesContainer = styled.div`
  position: absolute;
  z-index: 3;
  top: 16%;
  left: 10%;
  width: 80%;
  height: 50%;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 12px;
  pointer-events: none;
  overflow: visible;
`;

/** 单个眼睛 */
export const Eye = styled.div<{ $transition: string; $scale?: number }>`
  width: 11px;
  height: 19px;
  background: white;
  border-radius: 6px;
  box-shadow: 0 0 8px rgba(255,255,255,0.9), 0 0 16px rgba(255,255,255,0.4);
  transition: ${({ $transition }) => $transition};
  transform-origin: center center;
  transform: scale(${({ $scale }) => $scale ?? 1});
`;

/** 腮红容器 */
export const BlushContainer = styled.div<{ $color: string }>`
  position: absolute;
  z-index: 3;
  width: 14px;
  height: 8px;
  border-radius: 50%;
  pointer-events: none;
  transition: background 2.0s cubic-bezier(0.33, 0.0, 0.2, 1), opacity 0.6s ease;
  background: ${({ $color }) => $color};
`;

/** 左腮红 */
export const BlushLeft = styled(BlushContainer)<{ $color: string }>`
  top: 58%;
  left: 8%;
`;

/** 右腮红 */
export const BlushRight = styled(BlushContainer)<{ $color: string }>`
  top: 58%;
  right: 8%;
`;

/** 气泡容器 */
export const BubblesContainer = styled.div`
  position: absolute;
  width: 100%;
  height: 100%;
  pointer-events: none;
`;

/** 气泡 */
export const Bubble = styled.div<{ $delay: number; $size: number; $left: number; $top: number }>`
  position: absolute;
  border-radius: 50%;
  background: radial-gradient(circle at 30% 30%, rgba(255,255,255,0.4), rgba(255,255,255,0.06));
  border: 1px solid rgba(255,255,255,0.12);
  z-index: 0;
  opacity: 0;
  pointer-events: none;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  left: ${({ $left }) => $left}px;
  top: ${({ $top }) => $top}%;
  animation: ${bubbleRise} 5s ease-in infinite;
  animation-delay: ${({ $delay }) => $delay}s;
`;

/** 粒子容器 */
export const ParticlesContainer = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 10;
`;

/** 粒子 */
export const Particle = styled.div<{ $size: number; $color: string }>`
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  background: ${({ $color }) => $color};
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  transition: transform 0.4s ease-out, opacity 0.4s ease-out;
`;

/** 导出动画 */
export { fluidSpin, fluidSpinReverse, bubbleRise, squish, deepBreath, blink, blushFade, particleBurst };
