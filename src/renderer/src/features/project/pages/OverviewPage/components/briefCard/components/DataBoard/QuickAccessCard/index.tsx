import React from 'react';
import styled from 'styled-components';

export const QuickAccessCard = () => {
  return (
    <Wrapper>
      <TitleWrapper>
        <Title>快捷入口</Title>
      </TitleWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const TitleWrapper = styled.div`
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 26px;
`;

const Title = styled.div`
  color: #192022;
  font-size: 16px;
  font-weight: 600;
`;
