import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenCmd } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { CmdSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';

export const OpenCmd = ({
  projectModel,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const [, openCmd] = useProjectOpenCmd();

  const handleOpenCmd = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }
      await openCmd({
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
      <SvgWrapper onClick={projectModel ? handleOpenCmd : undefined}>
        {CmdSvg}
      </SvgWrapper>
    );
  }

  return (
    <Tooltip title="打开项目对应Cmd">
      <SvgWrapper onClick={projectModel ? handleOpenCmd : undefined}>
        {CmdSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
