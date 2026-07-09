import React, { ReactNode, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useUserThemeContext } from '../providers/userThemeConfig';
import { BodyWrapper, ContentWrapper, GhostWrapper, Wrapper } from './style';
import { FooterMenuCard } from './FooterMenuCard';
import { DisableBackground } from '../consts/layout';
import { LeftMenuCard } from './LeftMenuCard';

type LayoutProps = {
  children: ReactNode;
};

export const Layout = ({ children }: LayoutProps) => {
  const { themeClassName } = useUserThemeContext();

  const { pathname } = useLocation();

  const isShowContentBorder = useMemo(() => {
    return DisableBackground.indexOf(pathname) === -1;
  }, [pathname]);

  return (
    <Wrapper className={themeClassName}>
      <LeftMenuCard />
      <BodyWrapper>
        <GhostWrapper isShow={isShowContentBorder}>
          <ContentWrapper isShow={isShowContentBorder}>
            {children}
          </ContentWrapper>
        </GhostWrapper>
      </BodyWrapper>
      <FooterMenuCard />
    </Wrapper>
  );
};
