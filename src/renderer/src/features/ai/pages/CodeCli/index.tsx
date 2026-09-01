// info 编码 CLI 独立页面：全屏承载 CodeCli 工具面板（与知识库页面同级布局）
import React from 'react';
import styled from 'styled-components';
import { CodeCliPanel } from './CodeCliPanel';
import { Color } from '../../../../styles/Color';

/** 编码 CLI 页面 */
export const CodeCliPage: React.FC = () => {
  return (
    <Wrapper>
      <CodeCliPanel />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  position: relative;
  z-index: 5;
  display: flex;
  flex-direction: column;
  padding: 16px 32px 24px;
  box-sizing: border-box;
  background: linear-gradient(
    135deg,
    ${Color.Background} 0%,
    rgba(255, 255, 255, 0.4) 100%
  );
  backdrop-filter: blur(20px);
`;
