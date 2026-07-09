/**
 * 公共动画定义
 * 柔和渐变+光效设计系统
 * 统一管理所有关键帧动画，避免重复定义
 */
import { keyframes } from 'styled-components';

/* 打字指示器弹跳动画 */
export const bounce = keyframes`
  0%, 60%, 100% {
    transform: translateY(0);
  }
  30% {
    transform: translateY(-4px);
  }
`;

/* Glow 脉冲动画 */
export const glowPulse = keyframes`
  0%, 100% {
    box-shadow: 0 0 15px hsl(var(--primary) / 0.3);
  }
  50% {
    box-shadow: 0 0 25px hsl(var(--primary) / 0.5);
  }
`;

/* 浮动动画 */
export const floating = keyframes`
  0%, 100% {
    transform: translateY(0px);
  }
  50% {
    transform: translateY(-6px);
  }
`;

/* 渐变流动动画 */
export const gradientShift = keyframes`
  0% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0% 50%;
  }
`;

/* 淡入动画 */
export const fadeIn = keyframes`
  0% {
    opacity: 0;
  }
  100% {
    opacity: 1;
  }
`;

/* 滑入动画（从左） */
export const slideInLeft = keyframes`
  0% {
    opacity: 0;
    transform: translateX(-12px);
  }
  100% {
    opacity: 1;
    transform: translateX(0);
  }
`;

/* 滑入动画（从上） */
export const slideInTop = keyframes`
  0% {
    opacity: 0;
    transform: translateY(-12px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
`;

/* 缩放进入动画 */
export const scaleIn = keyframes`
  0% {
    opacity: 0;
    transform: scale(0.95);
  }
  100% {
    opacity: 1;
    transform: scale(1);
  }
`;

/* 脉冲动画 */
export const pulse = keyframes`
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.6;
  }
`;

/* 旋转动画 */
export const spin = keyframes`
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
`;

/* 状态脉冲动画 */
export const statusPulse = keyframes`
  0%, 100% {
    transform: scale(1);
    opacity: 1;
  }
  50% {
    transform: scale(1.1);
    opacity: 0.7;
  }
`;

/* 卡片进入动画 */
export const cardEnter = keyframes`
  0% {
    opacity: 0;
    transform: translateY(12px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
`;

/* 头像光晕动画 */
export const avatarGlow = keyframes`
  0%, 100% {
    box-shadow: 0 0 8px hsl(var(--primary) / 0.2);
  }
  50% {
    box-shadow: 0 0 16px hsl(var(--primary) / 0.4);
  }
`;
