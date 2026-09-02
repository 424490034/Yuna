/**
 * ide - IDE 独立页面入口
 *
 * 仅负责组装：包裹 Provider → 渲染 IdeContent。
 * 所有页面逻辑（布局、会话、编辑器状态等）位于 IdeContent。
 */
import React from 'react';
import styled from 'styled-components';
import { ConfigProvider, theme } from 'antd';
import { IdeContent } from './IdeContent';

/** IDE 独立页面 */
export const IdeFeature = (): React.ReactElement => {
  return (
    <ConfigProvider theme={{ algorithm: theme.defaultAlgorithm }}>
      <Wrapper>
        <IdeContent />
      </Wrapper>
    </ConfigProvider>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: hidden;
`;
