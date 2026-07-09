import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { ProjectDetail } from '../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { ProjectControl } from '../../../../../../../../../../../../main/utils/nodeServer/types/project/controlType';
import { ActionTab } from './ActionTab';
import { ProjectInfoTabKeys, ProjectInfoTabOptions } from './consts/actionTab';
import { ActionInfo } from './ActionInfo';

type ProjectInfoContentProps = {
  projectModel: ProjectDetail;
  loading: boolean;
  onRefresh: () => void;
  controlData: ProjectControl;
};

export const ProjectInfoContent = ({
  projectModel,
  controlData,
}: ProjectInfoContentProps) => {
  const [actionTabKey, setActionTab] = useState(ProjectInfoTabKeys.Basics);

  const handleTabChange = useCallback((tabKey: ProjectInfoTabKeys) => {
    setActionTab(tabKey);
  }, []);

  const actionOption = useMemo(() => {
    if (projectModel) {
      return ProjectInfoTabOptions.filter((item) => {
        if (item.value === ProjectInfoTabKeys.Git && !projectModel.isGit) {
          return false;
        }
        return true;
      });
    }
    return ProjectInfoTabOptions;
  }, [projectModel]);

  return (
    <Wrapper>
      <ActionTab
        options={actionOption}
        onTabChange={handleTabChange}
        actionTabKey={actionTabKey}
      />
      <ActionInfo
        actionTabKey={actionTabKey}
        projectModel={projectModel}
        controlData={controlData}
      />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  min-height: 300px;
  position: relative;
  padding-left: 130px;
  margin-top: 12px;
  padding-right: 12px;
`;
