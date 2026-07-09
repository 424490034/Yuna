import React, { useCallback, useMemo } from 'react';
import styled, { keyframes } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { useVideoTabConfigContext } from '../../providers/useVideoTabConfig';
import { VideoTabKeys, VideoTabOptions } from '../../consts/tabs';
import { IconPack } from '../../../../components/Icon';
import { ApiApp } from '@icon-park/react';
import { NavShineCard } from './components/NavShineCard';

export const Navigator = () => {
  const { onUpdateVideoTabKey } = useVideoTabConfigContext();

  const cards = useMemo(() => {
    return VideoTabOptions.filter(
      (opt) => opt.value !== VideoTabKeys.Navigator,
    );
  }, []);

  const handleEnter = useCallback(
    (key: VideoTabKeys) => {
      onUpdateVideoTabKey(key);
    },
    [onUpdateVideoTabKey],
  );

  return (
    <Container>
      <ParallaxBg>
        <ParallaxShape className="shape-1" />
        <ParallaxShape className="shape-2" />
        <ParallaxShape className="shape-3" />
        <ParallaxShape className="shape-4" />
        <ParallaxShape className="shape-5" />
      </ParallaxBg>

      <ContentWrapper>
        <Intro>
          <IntroTitle>光影工坊导航</IntroTitle>
          <IntroDesc>选择下方卡片进入对应功能模块</IntroDesc>
        </Intro>

        <Grid>
          {cards.map((item, idx) => (
            <NavShineCard
              key={item.value}
              childern={
                <ToolCard className="tool-card">
                  <ToolVisual>
                    <ToolIconBg />
                    <IconPack Comp={ApiApp} size={48} color={Color.Primary} />
                  </ToolVisual>
                  <ToolDetails>
                    <CardTitle data-emoji={idx % 2 === 0 ? '🚀' : '✨'}>
                      {item.label}
                    </CardTitle>
                    <CardDesc>{item.desc}</CardDesc>
                    <EnterButton onClick={() => handleEnter(item.value)}>
                      进入
                    </EnterButton>
                  </ToolDetails>
                </ToolCard>
              }
            />
          ))}
        </Grid>
      </ContentWrapper>
    </Container>
  );
};

const Container = styled.div`
  width: 100%;
  padding: 24px;
  position: relative;
`;

const ContentWrapper = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 24px;
`;

const Intro = styled.div`
  text-align: center;
`;

const IntroTitle = styled.h2`
  color: ${Color.Primary};
  font-size: ${FontSize.XXXXXLarge};
  font-weight: 700;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
`;

const IntroDesc = styled.p`
  color: ${Color.TextDesc};
  display: inline-block;
  margin-top: 8px;
  padding: 15px 24px;
  background: hsla(0, 0%, 100%, 0.7);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  box-shadow: 0 8px 32px rgba(31, 38, 135, 0.2);
`;

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 24px;
  @media (max-width: 1024px) {
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
  }
  @media (max-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
    gap: 16px;
  }
`;

const Card = styled.article`
  background: rgba(255, 255, 255, 0.7);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-radius: 16px;
  padding: 20px;
  min-height: 240px;
  box-shadow: 0 8px 32px rgba(31, 38, 135, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.2);
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition:
    transform 0.3s ease,
    box-shadow 0.3s ease;
  &:hover {
    transform: translateY(-5px);
    box-shadow: 0 15px 30px rgba(44, 104, 255, 0.2);
  }
`;

const CardTitle = styled.h3`
  color: ${Color.Primary};
  font-size: ${FontSize.XXLarge};
  line-height: 1.3;
  &::after {
    content: attr(data-emoji);
    font-size: ${FontSize.Medium};
    opacity: 0.8;
    margin-left: 8px;
    vertical-align: middle;
  }
`;

const CardDesc = styled.p`
  color: ${Color.TextDesc};
  font-size: ${FontSize.Small};
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin-bottom: 24px;
  min-width: 86px;
  border-radius: 8px;
`;

const EnterButton = styled.button`
  align-self: center;
  padding: 8px 16px;
  background: ${Color.Primary};
  color: ${Color.White};
  border: none;
  border-radius: 20px;
  cursor: pointer;
  font-weight: 600;
  position: relative;
  box-shadow: 0 4px 12px rgba(44, 104, 255, 0.3);
  transition: all 0.3s ease;
  &::after {
    content: ' \2192';
    opacity: 0;
    transform: translateX(-6px);
    display: inline-block;
    transition: all 0.3s;
  }
  &:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 20px rgba(44, 104, 255, 0.4);
    padding-right: 22px;
  }
  &:hover::after {
    opacity: 1;
    transform: translateX(4px);
  }
`;

const ToolVisual = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  position: relative;
  margin-bottom: 6px;
`;

const float = keyframes`
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-8px); }
`;

const ToolIconBg = styled.div`
  position: absolute;
  width: 88px;
  height: 88px;
  border-radius: 50%;
  background: radial-gradient(
    circle at center,
    rgba(44, 104, 255, 0.15),
    transparent 70%
  );
  filter: blur(16px);
  z-index: 0;
`;

const ToolDetails = styled.div`
  width: 100%;
  text-align: center;
  transform: translateZ(0);
  .ant-menu-item-icon {
    position: relative;
    z-index: 1;
    filter: drop-shadow(0 8px 12px rgba(44, 104, 255, 0.3));
    animation: ${float} 6s ease-in-out infinite;
  }
`;

const fadeInUp = keyframes`
  from { opacity: 0; transform: translateY(30px); }
  to { opacity: 1; transform: translateY(0); }
`;

const ParallaxBg = styled.div`
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  overflow: hidden;
`;

const slowDrift = keyframes`
  0% { transform: translate3d(0, 0, 0) rotate(0deg); }
  50% { transform: translate3d(10px, -10px, 0) rotate(2deg); }
  100% { transform: translate3d(0, 0, 0) rotate(0deg); }
`;

const ParallaxShape = styled.div`
  position: absolute;
  border-radius: 50%;
  opacity: 0.25;
  filter: blur(60px);
  will-change: transform;
  animation: ${slowDrift} 12s ease-in-out infinite;

  &.shape-1 {
    width: 420px;
    height: 420px;
    top: -120px;
    left: -80px;
    background: radial-gradient(
      circle at 30% 30%,
      ${Color.Primary},
      transparent 70%
    );
  }
  &.shape-2 {
    width: 360px;
    height: 360px;
    bottom: 8%;
    right: -40px;
    background: radial-gradient(
      circle at 70% 70%,
      ${Color.Primary},
      transparent 70%
    );
  }
  &.shape-3 {
    width: 280px;
    height: 280px;
    top: 40%;
    left: 10%;
    background: radial-gradient(
      circle at 50% 50%,
      ${Color.Primary},
      transparent 70%
    );
  }
  &.shape-4 {
    width: 200px;
    height: 200px;
    top: 18%;
    right: 14%;
    background: radial-gradient(
      circle at 50% 50%,
      ${Color.Primary},
      transparent 70%
    );
  }
  &.shape-5 {
    width: 160px;
    height: 160px;
    bottom: 18%;
    left: 18%;
    background: radial-gradient(
      circle at 50% 50%,
      ${Color.Primary},
      transparent 70%
    );
  }
`;

// 进入动画应用
const ToolCard = styled(Card)`
  animation: ${fadeInUp} 0.6s ease backwards;
`;
