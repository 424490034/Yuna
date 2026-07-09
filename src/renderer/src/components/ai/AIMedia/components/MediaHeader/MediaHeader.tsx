import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Segmented, Typography } from 'antd';
import { AIMEDIA_ROUTES } from '../../consts/routes';
import type { AIMediaRouteKey } from '../../types';

type MediaHeaderProps = {
  route: AIMediaRouteKey;
  onRouteChange: (key: AIMediaRouteKey) => void;
};

export const MediaHeader: React.FC<MediaHeaderProps> = ({
  route,
  onRouteChange,
}) => {
  const options = useMemo(
    () =>
      AIMEDIA_ROUTES.map((item) => ({
        label: item.label,
        value: item.key,
      })),
    [],
  );

  const handleChange = useCallback(
    (value: string | number) => {
      if (value === 'image' || value === 'video' || value === 'music') {
        onRouteChange(value);
      }
    },
    [onRouteChange],
  );

  return (
    <Wrapper>
      <Typography.Text strong>AI 创作</Typography.Text>
      <Segmented value={route} options={options} onChange={handleChange} />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
  background: #fff;
`;
