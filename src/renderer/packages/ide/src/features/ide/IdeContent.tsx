/**
 * ide - IDE 独立页面内容组件
 * 承载页面的核心逻辑与布局（当前为组织架构搭建阶段的最小占位）
 */
import React from 'react';
import styled from 'styled-components';
import { FontSize } from '../../styles/FontSize';
import { Color } from '../../styles/Color';

/** IDE 内容组件 */
export const IdeContent = (): React.ReactElement => {
  return (
    <Container>
      <Title>Yuna IDE</Title>
      <Desc>独立页面组织架构已就绪</Desc>
    </Container>
  );
};

const Container = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background: ${Color.Background};
`;

const Title = styled.h1`
  margin: 0;
  font-size: ${FontSize.XXXLarge};
  color: ${Color.TextPrimary};
`;

const Desc = styled.p`
  margin: 8px 0 0;
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;
