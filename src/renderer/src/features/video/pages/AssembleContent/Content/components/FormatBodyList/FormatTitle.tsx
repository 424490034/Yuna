import { Col, Row } from 'antd';
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../styles/Color';

export const FormatTitle = () => {
  return (
    <Wrapper>
      <StyledCol span={3}>编号</StyledCol>
      <StyledCol span={8}>文件内容</StyledCol>
      <StyledCol span={4}>拼装模式</StyledCol>
      <StyledCol span={5}>操作</StyledCol>
      <StyledCol span={4}>状态</StyledCol>
    </Wrapper>
  );
};

const Wrapper = styled(Row)`
  border-bottom: 1px dashed ${Color.WhiteBorderColor};
  height: 35px;
  line-height: 30px;
`;

const StyledCol = styled(Col)`
  padding: 0 8px;
  font-size: 16px;
  font-weight: bold;
  color: ${Color.WhiteTextColor};
`;

