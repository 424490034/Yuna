import { Button, Col, Row, Tooltip } from 'antd';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled, { CSSProperties } from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { IconPack } from '../../../../../../../../components/Icon';
import { Edit, DeleteFive, Loading } from '@icon-park/react';
import { useSocketPost } from '../../../../../../../../hooks/useSocketPost';
import {
  VideoTaskStatus,
  VideoTaskStatusDict,
} from '../../../../../../../../../../main/utils/nodeServer/types/video/taskStatus';
import { NodeIPCServerUrl } from '../../../../../../../../consts/request';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { EditAssembleModal } from '../../EditAssembleModal';
import { useProjectOpenExplorer } from '../../../../../../../../apis/basicsOrder';
import { ComposeTask } from '../../../../../../../../../../main/utils/nodeServer/types/video/compose';
import {
  useComposeTaskDel,
  useComposeTaskEdit,
  useComposeStart,
} from '../../../../../../apis/compose';

type FormatCardProps = {
  data: ComposeTask;
  number: number;
  onRefresh: () => void;
};

type TaskSocketResponse = {
  uuid: string;
  progress: number;
  status: VideoTaskStatus;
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
}) => (
  <Tooltip title={tooltipValue || value} placement="topLeft">
    <TextWrapper onClick={onClick} style={style}>
      {value && value}
    </TextWrapper>
  </Tooltip>
);

export const FormatCard = ({ data, number, onRefresh }: FormatCardProps) => {
  const [editOpen, setEditOpen] = useState(false);
  const [{ loading: editLoading }, editTask] = useComposeTaskEdit();
  const [{ loading: delLoading }, delTask] = useComposeTaskDel();
  const [{ loading: startLoading }, startCompose] = useComposeStart();
  const [, openExplorer] = useProjectOpenExplorer();
  const { success } = useMessage();
  const refreshLockRef = useRef<number>(0);

  const [{ data: socketData }] = useSocketPost<
    TaskSocketResponse,
    { uuid: string }
  >({
    auto: data.status === VideoTaskStatus.Formating && !!data.uuid,
    url: NodeIPCServerUrl.VideoComposeProgress,
    data: { uuid: data.uuid || '' },
    isAutoEnd: false,
  });

  const modeText = useMemo(
    () => (data.mode === 'video' ? '视频主控' : '音频主控'),
    [data.mode],
  );

  const handleDelTask = useCallback(async () => {
    await delTask({ data: { id: data.id } });
    success('删除成功');
    onRefresh();
  }, [data.id, delTask, success, onRefresh]);

  const handleStartCompose = useCallback(async () => {
    await startCompose({ data: { id: data.id } });
    success('操作成功');
    onRefresh();
  }, [data.id, startCompose, success, onRefresh]);

  const handleEditSubmit = useCallback(
    async (formValues: Partial<ComposeTask>) => {
      await editTask({ data: { ...formValues, id: data.id } });
      success('修改成功');
      setEditOpen(false);
      onRefresh();
    },
    [data.id, editTask, success, onRefresh],
  );

  const handleOpenExport = useCallback(
    async (filePath: string) => {
      await openExplorer({ data: { projectLocalPath: filePath } });
    },
    [openExplorer],
  );

  useEffect(() => {
    if (
      data.status === VideoTaskStatus.Formating &&
      socketData &&
      socketData?.progress === 100
    ) {
      const now = Date.now();
      if (now - (refreshLockRef.current || 0) >= 500) {
        refreshLockRef.current = now;
        onRefresh();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, socketData]);

  return (
    <>
      <Wrapper>
        <StyledCol span={1}>{number + 1}</StyledCol>
        <StyledCol span={10}>
          <Text value={`文件名称: ${data.name || ''}`} />
          {data.rename && <Text value={`重命名名称: ${data.rename}`} />}
          <Text
            value={`输出路径: ${data.exportPath}`}
            style={{ color: Color.Primary, cursor: 'pointer' }}
            onClick={() => handleOpenExport(data.exportPath)}
          />
        </StyledCol>
        <StyledCol span={4}>
          <Text value={modeText} />
        </StyledCol>
        <StyledCol span={5} style={{ display: 'flex', flexWrap: 'wrap' }}>
          <Tooltip title="开始拼装">
            <StyledButton
              loading={startLoading}
              type="primary"
              onClick={handleStartCompose}
              disabled={
                data.status !== VideoTaskStatus.WaitFormat &&
                data.status !== VideoTaskStatus.Error
              }
              icon={<IconPack Comp={Loading} />}
            />
          </Tooltip>
          <Tooltip title="修改">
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
              // disabled={data.status === VideoTaskStatus.Formating}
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
        <StyledCol span={4}>
          <Text
            value={VideoTaskStatusDict[data.status]}
            tooltipValue={
              data.status !== VideoTaskStatus.Formating
                ? data.status
                : `${socketData?.progress?.toFixed(2) || 0}%`
            }
          />
        </StyledCol>
        <ProgressWrapper
          style={{
            width: `${socketData?.uuid === (data.uuid || '') ? socketData?.progress || 0 : 0}%`,
          }}
        />
      </Wrapper>
      <EditAssembleModal
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        loading={editLoading}
        onConfirm={handleEditSubmit}
        task={data}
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
