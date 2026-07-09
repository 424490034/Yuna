import React from 'react';
import styled from 'styled-components';
import { WidgetWrapper } from '../WidgetWrapper';
import { WidgetType } from '../../consts';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { Color } from '../../../../../../styles/Color';
import { LocalImage } from '../../../../../../components/localImage';

export const EmptyWidget = () => {
  return (
    <WidgetWrapper title="开发中" type={WidgetType.DocsWidget}>
      <ContentWrapper>
        <div>
          <StyledImage name="empty" />
        </div>
        <StyledDesc>功能开发中,敬请期待~</StyledDesc>
      </ContentWrapper>
    </WidgetWrapper>
  );
};

const StyledImage = styled(LocalImage)`
  width: 100px;
  height: 100px;
  margin: 0 auto;
`;

const ContentWrapper = styled.div`
  display: flex;
  height: 100%;
  justify-content: center;
  overflow: auto;
  flex-flow: column;
  align-items: center;
  cursor: pointer;
`;

const StyledDesc = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
  color: ${Color.TextDarkGray};
  margin-top: 16px;
`;
