/**
 * WelcomeGuide 组件样式定义
 * 使用 styled-components 定义动画样式
 */
import styled, { keyframes, css } from 'styled-components';
import { Color } from '../../../styles/Color';
import { FontSize } from '../../../styles/FontSize';
import { FontWeight } from '../../../styles/FontWeight';

/**
 * 淡入动画关键帧
 */
const fadeIn = keyframes`
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
`;

/**
 * 向上滑入动画关键帧
 */
const slideUp = keyframes`
  from {
    opacity: 0;
    transform: translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
`;

/**
 * 缩放动画关键帧
 */
const scaleIn = keyframes`
  from {
    opacity: 0;
    transform: scale(0.9);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
`;

/**
 * Logo 容器样式
 * 包含呼吸动画效果
 */
export const LogoContainer = styled.div`
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: ${Color.PrimaryLight};
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.3s ease, box-shadow 0.3s ease;

  &:hover {
    transform: scale(1.05);
    box-shadow: 0 0 20px ${Color.PrimaryLight};
  }
`;

/**
 * 标题样式
 */
export const Title = styled.h1`
  font-size: ${FontSize.XXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextPrimary};
  margin: 0;
`;

/**
 * 描述文本样式
 */
export const Description = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextDesc};
  margin: 8px 0 0 0;
`;

/**
 * 功能项容器样式
 * 支持交错动画
 */
export const FeatureItemWrapper = styled.div<{ $index: number; $animate: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border-radius: 8px;
  background: ${Color.CardBg};
  border: 1px solid ${Color.BorderColor};
  transition: all 0.3s ease;
  opacity: 0;
  transform: translateY(20px);
  animation: ${(props) =>
    props.$animate
      ? css`
          ${slideUp} 0.5s ease forwards
        `
      : 'none'};
  animation-delay: ${(props) => (props.$animate ? `${props.$index * 0.1}s` : '0s')};

  &:hover {
    background: ${Color.BackgroundBlue};
    transform: translateY(-2px);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  }

  /* 支持减少动画偏好 */
  @media (prefers-reduced-motion: reduce) {
    animation: ${fadeIn} 0.3s ease forwards;
    animation-delay: 0s;
    transform: none;

    &:hover {
      transform: none;
    }
  }
`;

/**
 * 功能项图标容器样式
 */
export const FeatureIconWrapper = styled.span`
  flex-shrink: 0;
  font-size: ${FontSize.XLarge};
  color: ${Color.Primary};
`;

/**
 * 功能项内容容器样式
 */
export const FeatureContent = styled.div`
  flex: 1;
  min-width: 0;
`;

/**
 * 功能项标题样式
 */
export const FeatureTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

/**
 * 功能项描述样式
 */
export const FeatureDesc = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin-top: 4px;
`;

/**
 * 按钮容器样式
 */
export const ButtonContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  margin-top: 32px;
`;

/**
 * 主按钮样式
 * 包含悬停和点击动效
 */
export const PrimaryButton = styled.button<{ $loading?: boolean }>`
  height: 48px;
  min-width: 200px;
  padding: 0 32px;
  border-radius: 8px;
  background: ${Color.Primary};
  color: ${Color.White};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  position: relative;
  overflow: hidden;
  opacity: ${({ $loading }) => ($loading ? 0.7 : 1)};
  cursor: ${({ $loading }) => ($loading ? 'not-allowed' : 'pointer')};

  &::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0;
    height: 0;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.2);
    transform: translate(-50%, -50%);
    transition: width 0.6s ease, height 0.6s ease;
  }

  &:hover {
    background: ${Color.ActionsColor};
    transform: translateY(-2px);
    box-shadow: 0 8px 16px rgba(44, 104, 255, 0.3);

    &::before {
      width: 300px;
      height: 300px;
    }
  }

  &:active {
    transform: translateY(0);
    box-shadow: 0 2px 8px rgba(44, 104, 255, 0.3);
  }

  /* 支持减少动画偏好 */
  @media (prefers-reduced-motion: reduce) {
    transition: none;

    &:hover {
      transform: none;
      box-shadow: none;

      &::before {
        width: 0;
        height: 0;
      }
    }
  }
`;

/**
 * 次要按钮样式
 * 包含悬停和点击动效
 */
export const SecondaryButton = styled.button<{ $disabled?: boolean }>`
  height: 40px;
  min-width: 200px;
  padding: 0 24px;
  border-radius: 8px;
  background: transparent;
  color: ${Color.TextDesc};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
  border: none;
  cursor: ${({ $disabled }) => ($disabled ? 'not-allowed' : 'pointer')};
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  opacity: ${({ $disabled }) => ($disabled ? 0.5 : 1)};

  &:hover {
    color: ${Color.TextPrimary};
    background: ${Color.CardBg};
    transform: translateY(-1px);
  }

  &:active {
    transform: translateY(0);
  }

  /* 支持减少动画偏好 */
  @media (prefers-reduced-motion: reduce) {
    transition: none;

    &:hover {
      transform: none;
    }
  }
`;

/**
 * 卡片容器样式
 * 支持入场动画
 */
export const AnimatedCard = styled.div<{ $animate: boolean }>`
  width: 100%;
  max-width: 520px;
  border-radius: 16px;
  background: ${Color.White};
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.08);
  border: 1px solid ${Color.BorderColor};
  overflow: hidden;
  opacity: 0;
  animation: ${(props) =>
    props.$animate
      ? css`
          ${scaleIn} 0.5s ease forwards
        `
      : 'none'};

  /* 支持减少动画偏好 */
  @media (prefers-reduced-motion: reduce) {
    animation: ${fadeIn} 0.3s ease forwards;
  }
`;

/**
 * 卡片头部样式
 */
export const CardHeaderWrapper = styled.div`
  text-align: center;
  padding: 24px 24px 8px 24px;
`;

/**
 * 卡片内容样式
 */
export const CardContentWrapper = styled.div`
  padding: 16px 24px 24px 24px;
`;

/**
 * 功能列表容器样式
 */
export const FeatureListContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 32px;
`;
