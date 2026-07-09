import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenIdea } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { IdeaSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';
import { useMessage } from '../../../../../../../../../../../../../hooks/useMessage';

export const OpenIdea = ({
  projectModel,
  controlData,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const { info } = useMessage();

  const [, openIdea] = useProjectOpenIdea();

  const handleOpenIdea = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }
      if (!controlData?.ideaPath) {
        info('暂未配置IntelliJ IDEA安装路径,请在右上方进行配置');
        return;
      }

      await openIdea({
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
      <SvgWrapper onClick={projectModel ? handleOpenIdea : undefined}>
        {IdeaSvg}
      </SvgWrapper>
    );
  }

  return (
    <Tooltip title="使用IntelliJ IDEA打开项目">
      <SvgWrapper onClick={projectModel ? handleOpenIdea : undefined}>
        {IdeaSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
