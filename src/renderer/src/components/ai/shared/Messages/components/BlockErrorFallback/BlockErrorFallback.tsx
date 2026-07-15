// info BlockErrorFallback — 块级错误回退组件，可作为 ErrorBoundary 的 fallbackComponent 使用
import React from 'react';
import { WarningOutlined } from '@ant-design/icons';
import * as S from './BlockErrorFallback.styles';

export interface BlockErrorFallbackProps {
  error: Error;
  resetErrorBoundary?: () => void;
}

/**
 * BlockErrorFallback — 块级错误回退组件。
 * 可作为 ErrorBoundary 的 fallbackComponent 使用。
 * 虚线边框 + 错误提示 + 重试按钮。
 */
export const BlockErrorFallback: React.FC<BlockErrorFallbackProps> = ({ error, resetErrorBoundary }) => {
  return (
    <S.ErrorContainer>
      <S.ErrorIcon>
        <WarningOutlined />
      </S.ErrorIcon>
      <S.ErrorMessage>
        {error.message || '渲染异常'}
      </S.ErrorMessage>
      {resetErrorBoundary && (
        <S.RetryButton onClick={resetErrorBoundary}>
          重试
        </S.RetryButton>
      )}
    </S.ErrorContainer>
  );
};

export default BlockErrorFallback;