import React from 'react';
import { BasicsCSSTransition } from '../../../../../components/basicsCSSTransition';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

type VideoListCardProps = {
  show: boolean;
};

export const VideoListCard = ({ show }: VideoListCardProps) => {
  return (
    <Wrapper className="win11Scroll" show={show}>
      <BasicsCSSTransition show={show}>
        <ListWrapper>2154231542</ListWrapper>
      </BasicsCSSTransition>
    </Wrapper>
  );
};

const Wrapper = styled.div<{ show: boolean }>`
  width: ${({ show }) => (show ? '300px' : '0px')};
  transition: all 0.5s;
  background-color: ${Color.VideoBackground};
`;

const ListWrapper = styled.div`
  width: 300px;
  height: 100%;
  background-color: ${Color.VideoBackground};
`;
