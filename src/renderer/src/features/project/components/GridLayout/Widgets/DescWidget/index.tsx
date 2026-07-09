import React from 'react';
import styled from 'styled-components';
import { WidgetWrapper } from '../WidgetWrapper';
import { FontSize } from '../../../../../../styles/FontSize';
import { Color } from '../../../../../../styles/Color';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { WidgetType } from '../../consts';
import { LocalImage } from '../../../../../../components/localImage';

export const DescWidget = () => {
  return (
    <StyledWidgetWrapper
      title={
        <StyledHeaderWrapper>
          <LocalImage name="desc_title" width={17} height={20} />
          <StyledTitleWrapper>欢迎使用项目管理</StyledTitleWrapper>
        </StyledHeaderWrapper>
      }
      type={WidgetType.DescWidget}
    >
      <StyleBodyWrapper>
        <StyleContent>
          本功能旨在便于项目管理,无鼠标编程,以及具体项目细化工作划分并最终统计工作进度图表化等
        </StyleContent>
      </StyleBodyWrapper>
    </StyledWidgetWrapper>
  );
};

const StyledWidgetWrapper = styled(WidgetWrapper)`
  background: url('img/project/desc_body.png') no-repeat;
  background-position: 95% 100%;
  background-size: 45%;
`;

const StyledHeaderWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;

  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Regular};
  margin-top: 18px;

  padding: 0 24px;
`;

const StyledTitleWrapper = styled.div`
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  color: ${Color.TextPrimary};
  font-weight: ${FontWeight.Medium};
  font-size: ${FontSize.XXLarge};

  margin-left: 16px;
`;

const StyleBodyWrapper = styled.div`
  flex: 1;
  display: flex;

  margin-top: 9px;
  padding: 0 24px;

  overflow: auto;
`;

const StyleContent = styled.div`
  color: ${Color.TextDarkGray};
  font-size: ${FontSize.Medium};
  line-height: 26px;
`;
