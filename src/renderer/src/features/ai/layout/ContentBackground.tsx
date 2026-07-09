import React from 'react';
import styled from 'styled-components';

export const ContentBackground = () => {
  return (
    <Wrapper>
      <TopBgcWrapper />
      <LeftCircleBgcWrapper />
      <LeftCircleTwoBgcWrapper />
      <RightCircleBgcWrapper />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 64px;
  z-index: 1;
  user-select: none;
  pointer-events: none;
  overflow: hidden;
`;

const TopBgcWrapper = styled.div`
  background: linear-gradient(
    220deg,
    rgba(65, 135, 255, 0.3) 0%,
    rgba(105, 197, 255, 0.3) 100%
  );
  filter: blur(337px);
  position: absolute;
  top: -25.37%;
  left: -11.25%;
  width: 39.04%;
  height: 67.52%;
  z-index: 2;
`;

const LeftCircleBgcWrapper = styled.div`
  background: #ffffff;
  box-shadow: 0px 4px 71px 0px rgba(105, 160, 255, 0.1);
  border-radius: 50%;
  position: absolute;
  bottom: -36.3%;
  left: -8.75%;
  width: 31.35%;
  height: 55.46%;
  z-index: 1;
`;

const LeftCircleTwoBgcWrapper = styled.div`
  background: #ffffff;
  box-shadow: 0px 4px 71px 0px rgba(105, 160, 255, 0.1);
  border-radius: 50%;
  position: absolute;
  bottom: -26.57%;
  left: 10.26%;
  width: 32.19%;
  height: 55.46%;
  z-index: 2;
`;

const RightCircleBgcWrapper = styled.div`
  background: #ffffff;
  box-shadow: 0px 4px 71px 0px rgba(105, 160, 255, 0.2);
  width: 17.19%;
  height: 32.13%;
  border-radius: 50%;
  position: absolute;
  bottom: -16.94%;
  right: -8.59%;
  z-index: 1;
`;
