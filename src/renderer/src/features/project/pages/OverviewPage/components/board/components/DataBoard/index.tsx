import React from 'react';
import styled from 'styled-components';
import { LocalImage } from '../../../../../../../../components/localImage';

export const DataBoardCard = () => {
  return (
    <Wrapper>
      <Image name="dashBoard" fileType="gif" />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  position: relative;
  display: flex;
`;

const Image = styled(LocalImage)`
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  height: 100%;
  width: 100%;
  user-select: none;
  pointer-events: none;
`;
