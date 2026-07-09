import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenTrae } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { TraeSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';

export const OpenTrae = ({
  projectModel,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const [, openTrae] = useProjectOpenTrae();

  const handleOpenTrae = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }

      await openTrae({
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
    <SvgWrapper onClick={projectModel ? handleOpenTrae : undefined}>
      {TraeSvg}
    </SvgWrapper>;
  }

  return (
    <Tooltip title="使用Trae打开项目">
      <SvgWrapper onClick={projectModel ? handleOpenTrae : undefined}>
        {TraeSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
