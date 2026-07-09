import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenVscode } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { VscodeSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';

export const OpenVscode = ({
  projectModel,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const [, openVscode] = useProjectOpenVscode();

  const handleOpenVscode = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }

      await openVscode({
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
    <SvgWrapper onClick={projectModel ? handleOpenVscode : undefined}>
      {VscodeSvg}
    </SvgWrapper>;
  }

  return (
    <Tooltip title="使用vscode打开项目">
      <SvgWrapper onClick={projectModel ? handleOpenVscode : undefined}>
        {VscodeSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
