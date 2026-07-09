import styled, { css, keyframes } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';

// info 红点脉冲动画
const badgePulse = keyframes`
  0% { transform: scale(1); }
  50% { transform: scale(1.3); }
  100% { transform: scale(1); }
`;

// info 按钮容器
export const ButtonWrapper = styled.button<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: none;
  cursor: pointer;
  position: relative;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;

  ${({ $active }) =>
    $active
      ? css`
          background-color: ${Color.PrimaryLight};
          color: ${Color.Primary};
          box-shadow: 0 0 0 1px ${Color.PrimaryAlpha};
        `
      : css`
          background-color: transparent;
          color: ${Color.TextSecondary};

          &:hover {
            background-color: ${Color.EdgeWhiteAlpha10};
            color: ${Color.TextPrimary};
          }
        `}
`;

// info 图标文字
export const IconText = styled.span`
  font-size: ${FontSize.Large};
  line-height: 1;
  user-select: none;
`;

// info 红点徽标
export const Badge = styled.span`
  position: absolute;
  top: 2px;
  right: 2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: ${Color.Error};
  animation: ${badgePulse} 2s ease-in-out infinite;
`;
