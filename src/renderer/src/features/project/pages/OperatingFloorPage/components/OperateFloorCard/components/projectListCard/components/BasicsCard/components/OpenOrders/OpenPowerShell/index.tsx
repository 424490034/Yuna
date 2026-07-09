import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenPowerShell } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { PowerShellSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';

export const OpenPowerShell = ({
  projectModel,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const [, openPowerShell] = useProjectOpenPowerShell();

  const handleOpenPowerShell = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }
      await openPowerShell({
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
      <SvgWrapper onClick={projectModel ? handleOpenPowerShell : undefined}>
        {PowerShellSvg}
      </SvgWrapper>
    );
  }

  return (
    <Tooltip title="打开项目对应PowerShell">
      <SvgWrapper onClick={projectModel ? handleOpenPowerShell : undefined}>
        {PowerShellSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
