import { Col, Row } from 'antd';
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';

export const FormListHeader = () => {
  return (
    <Wrapper>
      <StyledCol span={8}>文件内容</StyledCol>
      <StyledCol span={6} className="required">
        转码格式
      </StyledCol>
      <StyledCol span={6}>重命名</StyledCol>
      <StyledCol span={3}>操作</StyledCol>
    </Wrapper>
  );
};

const Wrapper = styled(Row)`
  height: 35px;
  line-height: 30px;
  border-bottom: 1px dashed ${Color.WhiteBorderColor};
`;

const StyledCol = styled(Col)`
  padding: 0 8px;
  font-size: 16px;
  font-weight: bold;
  color: ${Color.WhiteTextColor};

  &.required::before {
    display: inline-block;
    margin-inline-end: 4px;
    color: ${Color.Error};
    font-size: ${FontSize.Medium};
    font-family: SimSun, sans-serif;
    line-height: 1;
    content: '*';
  }
`;
