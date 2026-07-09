import React, { useCallback } from 'react';
import styled from 'styled-components';
import { EditSubmit } from './EditSubmit';
import { NavTab } from './NavTab';
import { BasicsTabType } from '../../../../..';
import { IIconProps } from '@icon-park/react/lib/runtime';
import { useProjectTabConfigContext } from '../../providers/useTabConfig';
import { OverviewTabKeys, ProjectTabKeys } from '../../consts/tab';
import { IconPack } from '../../../../components/Icon';
import { ArrowCircleRight } from '@icon-park/react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import { isBoolean } from 'mathjs';

type TabKey<T> = T | OverviewTabKeys;

type NavigateTab<T> = {
  Comp: React.FunctionComponent<IIconProps>;
  hidden?: ProjectTabKeys[] | boolean;
} & BasicsTabType<TabKey<T>>;

type NavigateProps<T> = {
  tabs: NavigateTab<T>[];
  tabKey?: TabKey<T>;
  onUpdateTabKey?: (tabKey: T) => void;
};

export const Navigate = function <T>({
  tabs,
  tabKey: nowTabKey,
  onUpdateTabKey,
}: NavigateProps<T>) {
  const wnapp = useSelector((state: AllReducers) => state.apps.project);

  const {
    isBrief,
    handleUpdateIsBrief,
    projectTabKey,
    overviewTabKey,
    updateOverviewTabKey,
  } = useProjectTabConfigContext();

  const tabKey = nowTabKey || overviewTabKey;

  const handleTabKey = useCallback(
    (tabKey: OverviewTabKeys | T) => {
      if (onUpdateTabKey) {
        onUpdateTabKey(tabKey as T);
        return;
      }
      updateOverviewTabKey(tabKey as OverviewTabKeys);
    },
    [updateOverviewTabKey, onUpdateTabKey]
  );
  return (
    <Wrapper>
      <MainButtonWrapper>
        {projectTabKey === ProjectTabKeys.Overview && (
          <EditSubmit
            handleClick={() => {
              updateOverviewTabKey(OverviewTabKeys.CreateProject);
            }}
          />
        )}
      </MainButtonWrapper>
      <NavTabWrapper>
        {tabs.map((item) => {
          if (isBoolean(item.hidden) && item.hidden) {
            return;
          }
          if (item.hidden && item.hidden.indexOf(projectTabKey) !== -1) {
            return;
          }
          return (
            <NavTab<TabKey<T>>
              selected={item.value === tabKey}
              Comp={item.Comp}
              tabKey={item.value}
              key={item.value as string}
              onClick={handleTabKey}
              title={item.label}
            />
          );
        })}
      </NavTabWrapper>
      {wnapp.size === 'full' && projectTabKey === ProjectTabKeys.Overview && (
        <ActionWrapper
          onClick={() => {
            handleUpdateIsBrief(!isBrief);
          }}
        >
          <IconPack
            Comp={ArrowCircleRight}
            size={25}
            theme="filled"
            color="#333"
            style={{
              transition: 'all 1s',
              transform: `rotateZ(${isBrief ? '0' : '180deg'})`,
            }}
          />
        </ActionWrapper>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 50px;
  height: 100%;
  background-color: #f1f5f9;
  display: flex;
  flex-direction: column;
`;

const MainButtonWrapper = styled.div`
  width: 50px;
  height: 50px;

  display: flex;
  align-items: center;
  justify-content: center;
`;

const NavTabWrapper = styled.div`
  width: 50px;
  margin-top: 10px;
  flex: 1;
`;

const ActionWrapper = styled.div`
  width: 50px;
  height: 50px;

  display: flex;
  align-items: center;
  justify-content: center;

  cursor: pointer;
`;
