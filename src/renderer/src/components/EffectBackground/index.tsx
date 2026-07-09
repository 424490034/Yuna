import React, { useMemo } from 'react';
import styled, { keyframes } from 'styled-components';
import { Color } from '../../styles/Color';

type EffectBackgroundProps = {
  opacity?: number;
  className?: string;
};

// Gradient animation similar to demo, adapted to component form
const slide = keyframes`
  0% { transform: translateX(-25%); }
  100% { transform: translateX(25%); }
`;

const BgWrapper = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 0;
  pointer-events: none;
  transition: opacity 0.5s ease;
`;

const BgLayer = styled.div<{ $gradient: string }>`
  position: absolute;
  top: 0;
  bottom: 0;
  left: -50%;
  right: -50%;
  background-image: ${(p) => p.$gradient};
  animation: ${slide} 3s ease-in-out infinite alternate;

  &.bg2 {
    animation-direction: alternate-reverse;
    animation-duration: 4s;
  }

  &.bg3 {
    animation-duration: 5s;
  }
`;

export const EffectBackground: React.FC<EffectBackgroundProps> = ({
  opacity = 0.3,
  className,
}) => {
  const gradient = useMemo(
    () => `linear-gradient(-60deg, ${Color.Success} 50%, ${Color.Primary} 50%)`,
    [],
  );

  return (
    <BgWrapper className={className} style={{ opacity }} aria-hidden>
      <BgLayer className="bg" $gradient={gradient} />
      <BgLayer className="bg2" $gradient={gradient} />
      <BgLayer className="bg3" $gradient={gradient} />
    </BgWrapper>
  );
};

export default EffectBackground;

