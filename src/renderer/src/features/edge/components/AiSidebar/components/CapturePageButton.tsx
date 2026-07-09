import React, { memo, useMemo } from 'react';
import styled, { keyframes, css } from 'styled-components';
import { Tooltip } from 'antd';
import { LoadingOutlined, CheckCircleFilled, CloseCircleFilled, CameraFilled } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { PageCaptureStatus } from '../types';

// info CapturePageButton 组件 Props
export interface CapturePageButtonProps {
  // info 当前捕获状态
  status: PageCaptureStatus;
  // info 当前页面是否支持整页分析
  supported: boolean;
  // info 点击触发整页分析
  onClick: () => void;
}

// info 旋转动画
const spin = keyframes`
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
`;

// info 错误抖动动画
const shake = keyframes`
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-2px); }
  40% { transform: translateX(2px); }
  60% { transform: translateX(-2px); }
  80% { transform: translateX(2px); }
`;

// info 按钮容器
const ButtonWrapper = styled.button<{ $disabled: boolean; $status: PageCaptureStatus }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: ${({ $disabled }) => ($disabled ? Color.DisableColor : Color.TextSecondary)};
  cursor: ${({ $disabled }) => ($disabled ? 'not-allowed' : 'pointer')};
  font-size: ${FontSize.Small};
  transition: background 0.2s;
  height: 28px;

  &:hover {
    background: ${({ $disabled }) => ($disabled ? 'transparent' : Color.EdgeWhiteAlpha08)};
  }

  ${({ $status }) =>
    $status === 'error' &&
    css`
      animation: ${shake} 0.3s cubic-bezier(0.36, 0.07, 0.19, 0.97);
    `}
`;

// info 旋转图标容器
const SpinIcon = styled.span`
  display: inline-flex;
  align-items: center;
  animation: ${spin} 1s linear infinite;
`;

// info 分析整页按钮（F8）
// info 状态：idle / capturing / done / error / disabled
function CapturePageButtonImpl(props: CapturePageButtonProps) {
  const { status, supported, onClick } = props;

  // info 按钮禁用：不支持或正在分析中
  const disabled = !supported || status === 'capturing';

  // info 图标和文字内容
  const content = useMemo(() => {
    if (!supported) {
      return {
        icon: <CameraFilled />,
        text: '分析整页',
      };
    }
    switch (status) {
      case 'capturing':
        return {
          icon: (
            <SpinIcon>
              <LoadingOutlined style={{ color: Color.Primary }} />
            </SpinIcon>
          ),
          text: '分析中...',
        };
      case 'done':
        return {
          icon: <CheckCircleFilled style={{ color: Color.Success }} />,
          text: '已分析',
        };
      case 'error':
        return {
          icon: <CloseCircleFilled style={{ color: Color.Error }} />,
          text: '失败，点击重试',
        };
      default:
        return {
          icon: <CameraFilled />,
          text: '分析整页',
        };
    }
  }, [status, supported]);

  // info Tooltip 文案
  const tooltipTitle = !supported
    ? '内部页面不支持整页分析（仅支持 http/https）'
    : '分析整个页面，支持 AI 总结/翻译/提取要点';

  return (
    <Tooltip title={tooltipTitle} placement="bottom">
      <ButtonWrapper
        $disabled={disabled}
        $status={status}
        onClick={disabled ? undefined : onClick}
        type="button"
      >
        {content.icon}
        <span>{content.text}</span>
      </ButtonWrapper>
    </Tooltip>
  );
}

// info 分析整页按钮组件
export const CapturePageButton = memo(CapturePageButtonImpl);
