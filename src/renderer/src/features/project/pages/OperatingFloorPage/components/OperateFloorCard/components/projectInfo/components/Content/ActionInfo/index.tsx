import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../../../../../styles/Color';
import { ProjectDetail } from '../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { ProjectControl } from '../../../../../../../../../../../../../main/utils/nodeServer/types/project/controlType';
import { ProjectInfoTabKeys } from '../consts/actionTab';
import { ProjectTerminal } from './components/Terminal';
import { SwitchTransition } from '../../../../../../../../../../../components/SwitchTransition';
import { DescProjectInfo } from './components/ProjectInfo';
import { GitMenuInfo } from './components/GitInfo';

type ActionInfoProps = {
  projectModel: ProjectDetail;
  controlData: ProjectControl;
  actionTabKey: ProjectInfoTabKeys;
};

export const ActionInfo = ({ projectModel, actionTabKey }: ActionInfoProps) => {
  const Comp = useMemo(() => {
    const handout = {
      [ProjectInfoTabKeys.Basics]: (
        <DescProjectInfo projectModel={projectModel} />
      ),
      [ProjectInfoTabKeys.Git]: <GitMenuInfo projectModel={projectModel} />,
      [ProjectInfoTabKeys.Terminal]: (
        <ProjectTerminal projectModel={projectModel} />
      ),
    };

    return handout[actionTabKey];
  }, [actionTabKey, projectModel]);

  return (
    <Wrapper
      style={{
        display:
          actionTabKey === ProjectInfoTabKeys.Terminal ? 'flex' : undefined,
      }}
    >
      <SwitchTransition<ProjectInfoTabKeys>
        model="top"
        statusKey={actionTabKey}
      >
        <>{Comp}</>
      </SwitchTransition>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  min-height: 400px;
  border: 1px solid ${Color.BorderColorTwo};
  border-top-right-radius: 50px;
  padding: 24px;
  position: relative;
`;
