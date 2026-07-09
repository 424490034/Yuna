import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenAndroidStudio } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { AndroidStudioSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';
import { useMessage } from '../../../../../../../../../../../../../hooks/useMessage';

export const OpenAndroidStudio = ({
  projectModel,
  controlData,
  isShowTooltip,
  onRefresh,
}: OpenOrderProps) => {
  const { info } = useMessage();

  const [, openAndroidStudio] = useProjectOpenAndroidStudio();

  const handleOpenAndroidStudio = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }
      if (!controlData?.androidStudioPath) {
        info('暂未配置Android Studio安装路径,请在右上方进行配置');
        return;
      }

      await openAndroidStudio({
        data: {
          projectLocalPath: projectModel.projectLocalPath,
          projectId: projectModel.id,
        },
      });

      await onRefresh?.();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  if (!isShowTooltip) {
    return (
      <Tooltip title="使用Android Studio打开项目">
        <SvgWrapper
          onClick={projectModel ? handleOpenAndroidStudio : undefined}
        >
          {AndroidStudioSvg}
        </SvgWrapper>
      </Tooltip>
    );
  }
  return (
    <Tooltip title="使用Android Studio打开项目">
      <SvgWrapper onClick={projectModel ? handleOpenAndroidStudio : undefined}>
        {AndroidStudioSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
