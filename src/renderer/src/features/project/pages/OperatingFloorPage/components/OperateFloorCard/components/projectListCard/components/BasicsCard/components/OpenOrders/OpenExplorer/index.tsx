import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenExplorer } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { ExplorerSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';

export const OpenExplorer = ({
  projectModel,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const [, openExplorer] = useProjectOpenExplorer();

  const handleOpenExplorer = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }
      await openExplorer({
        data: {
          projectId: projectModel.id,
          projectLocalPath: projectModel.projectLocalPath,
        },
      });

      onRefresh?.();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  if (!isShowTooltip) {
    return (
      <SvgWrapper onClick={projectModel ? handleOpenExplorer : undefined}>
        {ExplorerSvg}
      </SvgWrapper>
    );
  }

  return (
    <Tooltip title="使用资源管理器打开项目">
      <SvgWrapper onClick={projectModel ? handleOpenExplorer : undefined}>
        {ExplorerSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
