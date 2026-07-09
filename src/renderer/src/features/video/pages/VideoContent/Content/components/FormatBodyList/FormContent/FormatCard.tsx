import { Button, Col, Row, Tooltip } from 'antd';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled, { CSSProperties } from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { VideoTask } from '../../../../../../../../../../main/utils/nodeServer/types/video';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { IconPack } from '../../../../../../../../components/Icon';
import { Edit, DeleteFive, Loading } from '@icon-park/react';
import { useSocketPost } from '../../../../../../../../hooks/useSocketPost';
import { VideoTaskStatus } from '../../../../../../../../../../main/utils/nodeServer/types/video/taskStatus';
import { NodeIPCServerUrl } from '../../../../../../../../consts/request';
import { TaskSocketRequest } from '../../../../../../../../../../main/utils/nodeServer/server/video/format/progress';
import { useVideoGlobalConfigContext } from '../../../../providers/videoGlobalConfig';
import {
  useDelVideoTask,
  useEditVideoTask,
} from '../../../../../../apis/videoTask';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { useStartVideoTaskFormat } from '../../../../../../apis/videoFormat';
import { useDebouncedCallback } from 'use-debounce';
import { VideoFilterStatus } from '../../../../consts/filterVideo';
import { confirm } from '../../../../../../../../components/confirm';
import { ExclamationCircleFilled } from '@ant-design/icons';
import { EditFormatModal } from '../../EditFormatModal';
import { EditFormatFormValues } from '../../EditFormatModal/consts/form';
import { useProjectOpenExplorer } from '../../../../../../../../apis/basicsOrder';

type FormatCardProps = {
  data: VideoTask;
  number: number;
};

type TaskSocketResponse = {
  id: string; // info 任务id
  progress: number;
  needRefresh: boolean;
};

const Text = ({
  value,
  style,
  onClick,
  tooltipValue,
}: {
  value?: string;
  style?: CSSProperties;
  onClick?: () => void;
  tooltipValue?: string;
}) => {
  return (
    <Tooltip title={tooltipValue || value} placement="topLeft">
      <TextWrapper onClick={onClick} style={style}>
        {value && value}
      </TextWrapper>
    </Tooltip>
  );
};

export const FormatCard = ({ data, number }: FormatCardProps) => {
  const [, openExplorer] = useProjectOpenExplorer();

  const [editOpen, setEditOpen] = useState(false);

  const [{ loading: editLoading }, editTask] = useEditVideoTask();

  const [{ loading: delLoading }, delTask] = useDelVideoTask();

  const [{ loading: startLoading }, startFormat] = useStartVideoTaskFormat();

  const { success } = useMessage();

  const { onRefreshTaskList, onUpdateFilterStatus, taskConfig } =
    useVideoGlobalConfigContext();

  const [{ data: socketData }, { debouncedLogoutOffSocket }] = useSocketPost<
    TaskSocketResponse,
    TaskSocketRequest
  >({
    auto: data.status === VideoTaskStatus.Formating,
    url: NodeIPCServerUrl.VideoFormatProgress,
    data: {
      id: data.id,
    },
    isAutoEnd: false,
  });

  useEffect(() => {
    return () => {
      if (data.status === VideoTaskStatus.Formating) {
        debouncedLogoutOffSocket();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (
      socketData?.needRefresh &&
      socketData.progress >= 100 &&
      data.status === VideoTaskStatus.WaitFormat
    ) {
      setTimeout(() => {
        onRefreshTaskList();
      }, 500);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socketData?.needRefresh, socketData?.progress]);

  const fileType = useMemo(() => {
    if (data.name) {
      const str = data.name.slice(data.name.lastIndexOf('.'));

      return str;
    }
    return null;
  }, [data.name]);

  const handleDelTask = useDebouncedCallback(
    async () => {
      if (data.status === VideoTaskStatus.Formating) {
        confirm({
          title: '文件正在进行转码,请确定是否需要删除!',
          icon: <ExclamationCircleFilled />,
          onOk: async () => {
            await delTask({
              data: {
                id: data.id,
              },
            });

            onRefreshTaskList();
          },
        });

        return;
      }

      await delTask({
        data: {
          id: data.id,
        },
      });

      onRefreshTaskList();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleStartFormat = useDebouncedCallback(
    async () => {
      await startFormat({
        data: {
          id: data.id,
        },
      });

      success('操作成功');

      onUpdateFilterStatus(VideoFilterStatus.Wait);
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleEditSubmit = useCallback(
    async (formValues: EditFormatFormValues) => {
      await editTask({
        data: {
          ...formValues,
          id: data.id,
        },
      });

      success('修改成功');

      setEditOpen(false);

      onRefreshTaskList();
    },
    [data.id, editTask, onRefreshTaskList, success],
  );

  const handleOpenExplorer = useDebouncedCallback(
    async (filePath) => {
      await openExplorer({
        data: {
          projectLocalPath: filePath,
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  return (
    <>
      <Wrapper>
        {/* 编号 */}
        <StyledCol span={1}>{number + 1}</StyledCol>
        {/* 文件内容 */}
        <StyledCol span={10}>
          <Text value={`文件名称: ${data.name}`} />
          {data.rename && <Text value={`重命名名称: ${data.rename}`} />}{' '}
          <Text
            value={`输出路径: ${
              data.status === VideoTaskStatus.WaitFormat
                ? data.exportPath
                : `${data.exportPath}\\${data.rename}`
            }`}
            style={{
              color: Color.Primary,
              cursor: 'pointer',
            }}
            onClick={() => {
              handleOpenExplorer(
                data.status === VideoTaskStatus.WaitFormat
                  ? data.exportPath
                  : `${data.exportPath}\\${data.rename}`,
              );
            }}
          />
          <Text value={`原文件格式: ${fileType}`} />
        </StyledCol>
        {/* 转码类型 */}
        <StyledCol span={4}>
          <Text value={data.formatType} />
        </StyledCol>
        {/* 操作 */}
        <StyledCol
          span={5}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
          }}
        >
          <Tooltip title="开始转换">
            <StyledButton
              loading={startLoading}
              type="primary"
              onClick={handleStartFormat}
              disabled={
                taskConfig?.formating ||
                data.status !== VideoTaskStatus.WaitFormat
              }
              icon={<IconPack Comp={Loading} />}
            />
          </Tooltip>
          <Tooltip title="转码修改">
            <StyledButton
              type="primary"
              disabled={data.status !== VideoTaskStatus.WaitFormat}
              icon={<IconPack Comp={Edit} theme="filled" />}
              onClick={() => setEditOpen(true)}
            />
          </Tooltip>
          <Tooltip title="删除">
            <StyledButton
              loading={delLoading}
              onClick={handleDelTask}
              icon={
                <IconPack
                  Comp={DeleteFive}
                  color={Color.Error}
                  theme="filled"
                />
              }
            />
          </Tooltip>
        </StyledCol>
        {/* 状态 */}
        <StyledCol span={4}>
          <Text
            value={data.statusDict}
            tooltipValue={
              data.status !== VideoTaskStatus.Formating
                ? data.statusDict
                : `${socketData?.progress?.toFixed(2) || 0}%`
            }
          />
        </StyledCol>
        <ProgressWrapper
          style={{
            width: `${
              socketData?.id === data.id ? socketData?.progress || 0 : 0
            }%`,
          }}
        />
      </Wrapper>
      <EditFormatModal
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        loading={editLoading}
        onSubmit={handleEditSubmit}
        taskDetail={data}
      />
    </>
  );
};

const Wrapper = styled(Row)`
  min-height: 80px;
  display: flex;
  align-items: center;
  position: relative;
  border-radius: 15px;
  margin-top: 8px;
`;

const ProgressWrapper = styled.div`
  width: 0;
  position: absolute;
  top: 0;
  bottom: 0;
  background-image: linear-gradient(to right, #0fd84f6a 0%, #f9f04752 100%);
  transition: 0.5s ease;
  display: block;
  z-index: 2;
  border-radius: 15px;
  pointer-events: none;
  user-select: none;
`;

const StyledCol = styled(Col)`
  padding: 0 8px;
  font-size: 16px;
  font-weight: bold;
  color: ${Color.WhiteTextColor};
  position: relative;
  z-index: 3;

  &.center {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
  }
`;

const StyledButton = styled(Button)`
  margin-right: 8px;
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const TextWrapper = styled.div`
  font-size: ${FontSize.Small};
  margin-bottom: 4px;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  width: 100%;
`;
