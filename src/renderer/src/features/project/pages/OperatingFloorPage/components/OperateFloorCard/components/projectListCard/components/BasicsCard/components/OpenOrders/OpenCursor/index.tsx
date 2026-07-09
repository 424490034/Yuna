import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenCursor } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { CursorSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';

export const OpenCursor = ({
  projectModel,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const [, openCursor] = useProjectOpenCursor();

  const handleOpenCursor = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }

      await openCursor({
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
    <SvgWrapper onClick={projectModel ? handleOpenCursor : undefined}>
      {CursorSvg}
    </SvgWrapper>;
  }

  return (
    <Tooltip title="使用Cursor打开项目">
      <SvgWrapper onClick={projectModel ? handleOpenCursor : undefined}>
        {CursorSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
