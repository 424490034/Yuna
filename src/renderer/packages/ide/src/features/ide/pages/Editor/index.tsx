/**
 * ide - 编辑器页
 * 编辑器主体占位，后续接入编辑器核心（文件树、标签页、编辑区）
 */
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { Spacing } from '../../../../styles/Spacing';
import { Radius } from '../../../../styles/Radius';

/** 编辑器页组件 */
export const EditorPage = (): React.ReactElement => {
  return (
    <Container>
      <EmptyHint>编辑器区域待开发</EmptyHint>
    </Container>
  );
};

const Container = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Medium};
  background: ${Color.CardBg};
`;

const EmptyHint = styled.div`
  padding: ${Spacing.LG};
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
`;
