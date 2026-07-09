import { Tooltip } from 'antd';
import React from 'react';
import { useProjectOpenWeChat } from '../../../../../../../../../../../../../apis/basicsOrder';
import { useDebouncedCallback } from 'use-debounce';
import { WeChatSvg } from '../../../../../../../../../../../consts/svg';
import styled from 'styled-components';
import { OpenOrderProps } from '..';
import { useMessage } from '../../../../../../../../../../../../../hooks/useMessage';

export const OpenWeChat = ({
  projectModel,
  controlData,
  isShowTooltip = true,
  onRefresh,
}: OpenOrderProps) => {
  const { info } = useMessage();

  const [, openWeChat] = useProjectOpenWeChat();

  const handleOpenWeChat = useDebouncedCallback(
    async () => {
      if (!projectModel) {
        return;
      }
      if (!controlData?.weChatInstallPath) {
        info('暂未配置微信开发者工具安装路径,请在右上方进行配置');
        return;
      }

      await openWeChat({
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
      <SvgWrapper onClick={projectModel ? handleOpenWeChat : undefined}>
        {WeChatSvg}
      </SvgWrapper>
    );
  }

  return (
    <Tooltip title="使用微信开发者工具打开项目(如未正常打开,请在软件中手动打开工具 -> 设置 -> 安全设置)">
      <SvgWrapper onClick={projectModel ? handleOpenWeChat : undefined}>
        {WeChatSvg}
      </SvgWrapper>
    </Tooltip>
  );
};

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
`;
