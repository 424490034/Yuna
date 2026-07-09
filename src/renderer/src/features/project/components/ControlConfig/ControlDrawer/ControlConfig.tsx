import React, { useCallback } from 'react';
import {
  useEditProjectControl,
  useProjectControl,
} from '../../../apis/control';
import styled from 'styled-components';
import { Col, Radio, RadioChangeEvent, Row, Tooltip } from 'antd';
import { TerminalOpenOptions } from '../../../../../../../main/utils/nodeServer/types/project/controlType/terminalOpenTypes';
import { Spinner } from '../../../../../components/Spinner';
import { FileSelectInput } from '../../../../../components/Form';
import { FontSize } from '../../../../../styles/FontSize';
import { Color } from '../../../../../styles/Color';
import { FontWeight } from '../../../../../styles/FontWeight';
import { InfoCircleOutlined } from '@ant-design/icons';
import { useMessage } from '../../../../../hooks/useMessage';

export const ControlConfig = () => {
  const { success } = useMessage();

  const [{ data: controlData, loading: refreshLoading }, refresh] =
    useProjectControl();

  const [, updateControl] = useEditProjectControl();

  const handleTerminalChange = useCallback(
    async ({ target }: RadioChangeEvent) => {
      if (target.value) {
        await updateControl({
          data: {
            terminalOpenType: target.value,
          },
        });

        refresh();

        success('修改终端成功');
      }
    },
    [refresh, success, updateControl]
  );

  const handleWeChatChange = useCallback(
    async (filePath?: string) => {
      if (filePath) {
        await updateControl({
          data: {
            weChatInstallPath: filePath,
          },
        });

        refresh();

        success('修改微信开发者安装路径成功');
      }
    },
    [refresh, success, updateControl]
  );

  const handleIdeaChange = useCallback(
    async (filePath?: string) => {
      if (filePath) {
        await updateControl({
          data: {
            ideaPath: filePath,
          },
        });

        refresh();

        success('修改IntelliJ IDEA安装路径成功');
      }
    },
    [refresh, success, updateControl]
  );

  const handleAndroidStudioChange = useCallback(
    async (filePath?: string) => {
      if (filePath) {
        await updateControl({
          data: {
            androidStudioPath: filePath,
          },
        });

        refresh();

        success('修改AndroidStudio安装路径成功');
      }
    },
    [refresh, success, updateControl]
  );

  return (
    <Wrapper>
      <Spinner loading={refreshLoading}>
        <ActionWrapper>
          <Label>终端启动模式</Label>
          <Content>
            <Radio.Group
              options={TerminalOpenOptions}
              onChange={handleTerminalChange}
              value={controlData?.terminalOpenType}
            />
          </Content>
        </ActionWrapper>
        <ActionWrapper>
          <Tooltip title="请配置微信开发者工具安装路径(选中bin文件夹下对应cli.bat文件)">
            <Label>
              微信开发者工具
              <InfoCircleOutlined style={{ marginLeft: 8 }} />
            </Label>
          </Tooltip>
          <Content>
            <FileSelectInput
              accept="bat"
              value={controlData?.weChatInstallPath}
              onChange={handleWeChatChange}
            />
          </Content>
        </ActionWrapper>
        <ActionWrapper>
          <Tooltip title="请配置IntelliJ IDEA安装路径bin下exe文件(您的IntelliJ IDEA安装路径/bin/idea64.exe(也可能是idea.exe))">
            <Label>
              IntelliJ IDEA
              <InfoCircleOutlined style={{ marginLeft: 8 }} />
            </Label>
          </Tooltip>
          <Content>
            <FileSelectInput
              accept="exe"
              value={controlData?.ideaPath}
              onChange={handleIdeaChange}
            />
          </Content>
        </ActionWrapper>
        <ActionWrapper>
          <Tooltip title="请配置Android Studio安装路径bin下exe文件(您的Android Studio安装路径/bin/studio64.exe(也可能是studio.exe))">
            <Label>
              Android Studio
              <InfoCircleOutlined style={{ marginLeft: 8 }} />
            </Label>
          </Tooltip>
          <Content>
            <FileSelectInput
              accept="exe"
              value={controlData?.androidStudioPath}
              onChange={handleAndroidStudioChange}
            />
          </Content>
        </ActionWrapper>
      </Spinner>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const ActionWrapper = styled(Row)`
  margin-bottom: 24px;
  display: flex;
  align-items: center;
`;

const Label = styled(Col)`
  width: 150px;
  font-size: ${FontSize.Medium};
  color: ${Color.TextColor};
  font-weight: ${FontWeight.Bold};
`;

const Content = styled(Col)`
  flex: 1;
`;
