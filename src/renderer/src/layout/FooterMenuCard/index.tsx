import React from 'react';
import { DefaultFooterMenu } from '../../consts/layout';
import { FooterWrapper, MenuWrapper } from './style';
import { MenuCard } from './MenuCard';

export const FooterMenuCard = () => {
  return (
    <FooterWrapper>
      <MenuWrapper>
        {DefaultFooterMenu.map((item) => (
          <MenuCard key={item.name} menuInfo={item} />
        ))}
      </MenuWrapper>
    </FooterWrapper>
  );
};
