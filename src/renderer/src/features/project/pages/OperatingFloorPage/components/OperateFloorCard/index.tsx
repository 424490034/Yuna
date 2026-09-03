import React, { useMemo } from 'react';
import { useProjectTabConfigContext } from '../../../../providers/useTabConfig';
import { OperateFloorTabKeys } from './consts/tab';
import styled from 'styled-components';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../../../../reducers';
import { ProjectListCard } from './components/projectListCard';
import { ProjectGroupCard } from './components/projectGroupCard';
import { ProjectInfo } from './components/projectInfo';

export const OperateFloorCard = () => {
  const { operateFloorTabKey } = useProjectTabConfigContext();

  const wnapp = useSelector((state: AllReducers) => state.apps.project);

  const Comp = useMemo(() => {
    return {
      [OperateFloorTabKeys.ProjectList]: <ProjectListCard />,
      [OperateFloorTabKeys.ProjectGroup]: <ProjectGroupCard />,
      [OperateFloorTabKeys.ProjectInfo]: <ProjectInfo />,
    }[operateFloorTabKey];
  }, [operateFloorTabKey]);
  return (
    <Wrapper
      className={`brief-card win11Scroll ${
        wnapp.size === 'full' ? 'left-show' : ''
      }`}
    >
      {Comp}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  overflow: auto;
  transition: all 0.5s;
  &.left-show {
    border-left: 1px solid #ececec;
  }
`;
