import React, { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Tooltip } from 'antd';
import { GhostWrapper, StyledMenuCard } from './style';
import { FooterMenu } from '../../consts/layout';

type MenuCardProps = {
  menuInfo: FooterMenu;
};

export const MenuCard = ({
  menuInfo: { icon, name, route },
}: MenuCardProps) => {
  const navigate = useNavigate();

  const handleClick = useCallback(() => {
    if (route) {
      navigate(route);
    }
  }, [navigate, route]);

  return (
    <Tooltip title={name}>
      <GhostWrapper onClick={handleClick}>
        <StyledMenuCard className="menu-card">{icon}</StyledMenuCard>
      </GhostWrapper>
    </Tooltip>
  );
};
