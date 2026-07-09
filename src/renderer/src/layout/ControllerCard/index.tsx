import React from 'react';
import styled from 'styled-components';
import { Color } from '../../styles/Color';
import BackdropImage from '../../assets/basics/backdrop.png';
import { BasicsInfoCard } from './BasicsInfoCard';
import { useUserLayoutConfigContext } from '../../providers/Layout/userLayoutConfig';

export const ControllerCard = () => {
  const { fold } = useUserLayoutConfigContext();

  return (
    <Wrapper className={fold ? 'fold' : 'unfold'}>
      <ContentWrapper>
        <BasicsInfoCard />
      </ContentWrapper>
      <BackdropWrapper />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  height: 100%;
  transition: all 1s;
  border-radius: 15px;
  position: relative;

  &.unfold {
    width: 329px;
  }

  &.fold {
    width: 120px;
  }

  & .unfold-child-card {
    transition: all 1s;
    display: inline;

    animation-name: unfold-show-ani;
    animation-duration: 1s;
  }

  & .fold-child-card {
    transition: all 1s;
    display: none;
  }
`;

const BackdropWrapper = styled.div`
  background: ${Color.LayoutBackdropBackground};
  backdrop-filter: ${Color.LayoutBackdrop};
  box-shadow: 0 0 10px rgba(0, 0, 0, 0.25);
  border-radius: 15px;

  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1;

  &::after {
    background-image: url(${BackdropImage});
    content: '';
    pointer-events: none;
    position: absolute;
    z-index: 99999;
    width: 100%;
    height: 100%;
    background-position: 100% 100%;
    background-repeat: no-repeat;
    opacity: 1;
  }
`;

const ContentWrapper = styled.div`
  margin: 15px;
  position: relative;
  z-index: 2;
`;
