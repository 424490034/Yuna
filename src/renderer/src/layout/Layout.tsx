import React, { ReactNode, useMemo } from 'react';
import styled from 'styled-components';
import { useUserThemeContext } from '../providers/userThemeConfig';
import { getAllColorRegister } from '../utils/color';
import { ControllerCard } from './ControllerCard';
import { useUserLayoutConfigContext } from '../providers/Layout/userLayoutConfig';

type LayoutProps = {
  children: ReactNode;
};

export const NewLayout = ({ children }: LayoutProps) => {
  const { boardOpen } = useUserLayoutConfigContext();

  const { themeClassName } = useUserThemeContext();

  const themeStr = useMemo(() => {
    return getAllColorRegister();
  }, []);

  return (
    <Wrapper className={themeClassName} theme={themeStr}>
      <ControllerCard />
      {boardOpen && <ContentWrapper>{children}</ContentWrapper>}
    </Wrapper>
  );
};

const Wrapper = styled.div<{ theme: string }>`
  display: flex;
  height: 100vh;
  width: 100vw;
  border-radius: 15px;
  transition: all 0.5s;

  ${({ theme }) => theme}
`;

const ContentWrapper = styled.div`
  height: 100%;
  margin-left: 24px;
  flex: 1;
`;
