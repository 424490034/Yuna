import React, { useEffect, useRef } from 'react';
import { TerminalCard } from '../../../../../../../../../../../../components/Terminal';
import { ProjectDetail } from '../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { getUUid } from '../../../../../../../../../../../../utils/uuid';
import { useProjectTabConfigContext } from '../../../../../../../../../../providers/useTabConfig';
import { FitAddon } from '@xterm/addon-fit';
import styled from 'styled-components';

type ProjectTerminalProps = {
  projectModel: ProjectDetail;
};

export const ProjectTerminal = ({ projectModel }: ProjectTerminalProps) => {
  const { projectApp } = useProjectTabConfigContext();

  const terminalRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.fit();
      setTimeout(() => {
        terminalRef.current?.fit();
      }, 600);
    }
  }, [projectApp, projectApp?.dim, projectApp?.size]);
  return (
    <Wrapper>
      <TerminalCard
        path={projectModel.projectLocalPath}
        id={getUUid()}
        projectId={`${projectModel.id}`}
        terminalRef={terminalRef}
      />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  position: absolute;
  top: 24px;
  left: 24px;
  right: 24px;
  bottom: 24px;
`;
