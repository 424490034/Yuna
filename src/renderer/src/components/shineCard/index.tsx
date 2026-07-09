import React, { ReactNode, useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';

type ShineCardProps = {
  childern?: ReactNode;
  width?: number;
  height?: number;
};

const CONFIG = {
  proximity: 40,
  spread: '80',
  blur: '20',
  gap: '32',
  vertical: false,
  opacity: '0',
};

export const ShineCard = ({ childern, width, height }: ShineCardProps) => {
  const articleRef = useRef<HTMLElement>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  const update = useCallback((event: PointerEvent) => {
    if (!articleRef.current) {
      return;
    }
    const CARD = articleRef.current;
    // get the angle based on the center point of the card and pointer position
    // Check the card against the proximity and then start updating
    const CARD_BOUNDS = CARD?.getBoundingClientRect();
    // Get distance between pointer and outerbounds of card
    if (
      event?.x > CARD_BOUNDS.left - CONFIG.proximity &&
      event?.x < CARD_BOUNDS.left + CARD_BOUNDS.width + CONFIG.proximity &&
      event?.y > CARD_BOUNDS.top - CONFIG.proximity &&
      event?.y < CARD_BOUNDS.top + CARD_BOUNDS.height + CONFIG.proximity
    ) {
      // If within proximity set the active opacity
      CARD.style.setProperty('--active', '1');
    } else {
      CARD.style.setProperty('--active', CONFIG.opacity);
    }
    const CARD_CENTER = [
      CARD_BOUNDS.left + CARD_BOUNDS.width * 0.5,
      CARD_BOUNDS.top + CARD_BOUNDS.height * 0.5,
    ];
    let ANGLE =
      (Math.atan2(event?.y - CARD_CENTER[1], event?.x - CARD_CENTER[0]) * 180) /
      Math.PI;
    ANGLE = ANGLE < 0 ? ANGLE + 360 : ANGLE;
    CARD.style.setProperty('--start', `${ANGLE + 90}`);
  }, []);

  const restyle = useCallback(() => {
    if (!containerRef.current) {
      return;
    }

    containerRef.current.style.setProperty('--gap', CONFIG.gap);
    containerRef.current.style.setProperty('--blur', CONFIG.blur);
    containerRef.current.style.setProperty('--spread', CONFIG.spread);
    containerRef.current.style.setProperty(
      '--direction',
      CONFIG.vertical ? 'column' : 'row'
    );
  }, []);

  useEffect(() => {
    document.body.addEventListener('pointermove', update);
    restyle();
    // update();

    return () => {
      document.body.removeEventListener('pointermove', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Wrapper ref={containerRef} style={{ width, height }}>
      <Article ref={articleRef} style={{ width, height }}>
        <GlowsWrapper>{childern}</GlowsWrapper>
      </Article>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  --border: hsl(280 10% 50% / 1);
  --card: hsl(237 36% 10%);
  --color: hsl(240 18% 80%);
  --border-width: 2px;
  --border-radius: 12px;
  --gradient: conic-gradient(
    from 180deg at 50% 70%,
    hsla(0, 0%, 98%, 1) 0deg,
    #eec32d 72.0000010728836deg,
    #ec4b4b 144.0000021457672deg,
    #709ab9 216.00000858306885deg,
    #4dffbf 288.0000042915344deg,
    hsla(0, 0%, 98%, 1) 1turn
  );

  --spread: 60;
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  flex-direction: var(--direction);
  gap: calc(var(--gap) * 1px);
  justify-content: center;
  place-items: center;
  position: relative;
  padding: 2rem;
  touch-action: none;
`;

const Article = styled.article`
  --active: 0.15;
  --start: 0;
  height: 100%;
  padding: 3px;
  aspect-ratio: 330 / 400;
  border-radius: var(--border-radius);
  min-width: 280px;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  position: relative;

  &::before {
    position: absolute;
    inset: 0;
    border: var(--border-width) solid transparent;
    content: '';
    border-radius: var(--border-radius);
    pointer-events: none;
    background: var(--border);
    background-attachment: fixed;
    border-radius: var(--border-radius);
    mask: linear-gradient(#0000, #0000),
      conic-gradient(
        from
          calc(
            ((var(--start) + (var(--spread) * 0.25)) - (var(--spread) * 1.5)) *
              1deg
          ),
        hsl(0 0% 100% / 0.15) 0deg,
        white,
        hsl(0 0% 100% / 0.15) calc(var(--spread) * 2.5deg)
      );
    mask-clip: padding-box, border-box;
    mask-composite: intersect;
    opacity: var(--active);
    transition: opacity 1s;
  }

  &::after {
    --bg-size: 100%;
    content: '';
    pointer-events: none;
    position: absolute;
    background: var(--gradient);
    background-attachment: fixed;
    border-radius: var(--border-radius);
    opacity: var(--active, 0);
    transition: opacity 1s;
    --alpha: 0;
    inset: 0;
    border: var(--border-width) solid transparent;
    mask: linear-gradient(#0000, #0000),
      conic-gradient(
        from
          calc(
            ((var(--start) + (var(--spread) * 0.25)) - (var(--spread) * 0.5)) *
              1deg
          ),
        #0000 0deg,
        #fff,
        #0000 calc(var(--spread) * 0.5deg)
      );
    filter: brightness(1.5);
    mask-clip: padding-box, border-box;
    mask-composite: intersect;
  }
`;

const GlowsWrapper = styled.div`
  flex: 1;
  background: var(--card);
  z-index: 11;
  border-radius: var(--border-radius);
`;
