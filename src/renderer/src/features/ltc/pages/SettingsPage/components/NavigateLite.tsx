import React, { useCallback } from 'react';
import styled from 'styled-components';
import { NavTab } from '../../../../project/components/navigate/NavTab';
import type { IIconProps } from '@icon-park/react/lib/runtime';
import { Color } from '../../../../../styles/Color';

type LiteNavigateTab<T> = {
  label: string;
  value: T;
  Comp: React.FunctionComponent<IIconProps>;
};

type LiteNavigateProps<T> = {
  tabs: Array<LiteNavigateTab<T>>;
  tabKey: T;
  onUpdateTabKey: (tabKey: T) => void;
};

export const NavigateLite = function <T>({
  tabs,
  tabKey,
  onUpdateTabKey,
}: LiteNavigateProps<T>) {
  const handleTabKey = useCallback(
    (tKey: T) => {
      onUpdateTabKey(tKey);
    },
    [onUpdateTabKey],
  );

  return (
    <Wrapper>
      <NavTabWrapper>
        {tabs.map((item) => (
          <NavTab<T>
            selected={item.value === tabKey}
            Comp={item.Comp}
            tabKey={item.value}
            key={String(item.value)}
            onClick={() => handleTabKey(item.value)}
            title={item.label}
          />
        ))}
      </NavTabWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 50px;
  height: 100%;
  background-color: ${Color.BackgroundSecondary};
  display: flex;
  flex-direction: column;
`;

const NavTabWrapper = styled.div`
  width: 50px;
  margin-top: 10px;
  flex: 1;
`;
