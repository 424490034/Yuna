import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { WindowWrapperConfigProvider } from '../../../../providers/windowWrapperConfig';
import { HeaderAction } from './Content/components/HeaderAction';
import { FormatBodyList } from './Content/components/FormatBodyList';
import { FormatFooter } from './Content/components/FormatFooter';
import { CreateFormatModal } from './Content/components/CreateFormatModal';
import {
  CreateFormatFormName,
  CreateFormatFormValues,
  FormatFormList,
} from './Content/components/CreateFormatModal/consts/form';
import { useCreateVideoTask } from '../../apis/videoTask';
import { VideoTaskRequest } from '../../../../../../main/utils/nodeServer/server/video/task/add';
import { FormatVideoSelectType } from '../../../../consts/video';
import { useMessage } from '../../../../hooks/useMessage';
import { useVideoGlobalConfigContext } from './providers/videoGlobalConfig';
import { WinContentWrapper } from '../../../../components/winContentWrapper';
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { useVideoFfmpegStatus } from '../../apis/ffmpegStatus';

const WrapperID = 'video-format-wrapper';

type VideoContentProps = {
  action: string;
};

export const VideoContent = ({ action }: VideoContentProps) => {
  const { onRefreshTaskList } = useVideoGlobalConfigContext();

  const { success, confirm } = useMessage();

  const [{ loading }, createTask] = useCreateVideoTask();
  const [{ loading: statusLoading }, queryFfmpegStatus] = useVideoFfmpegStatus();

  /** 转码前预检 FFmpeg：缺失时引导用户前往 IDE 设置 → 工具 → 转换内核安装 */
  const ensureFfmpeg = useCallback(async (): Promise<boolean> => {
    try {
      const response = await queryFfmpegStatus();
      if (response?.data?.available) {
        return true;
      }
    } catch {
      // info 探测失败按不可用处理，继续走引导
    }
    confirm({
      title: '未检测到 FFmpeg',
      content:
        '视频转码需要 FFmpeg。请前往 IDE 设置 → 工具 → 转换内核 安装 FFmpeg 引擎，或安装系统 FFmpeg 后重试。',
      okText: '打开 IDE',
      cancelText: '取消',
      onOk: () => {
        void window.electron?.ide.openWindow?.();
      },
    });
    return false;
  }, [confirm, queryFfmpegStatus]);

  const [open, setOpen] = useState(false);

  const [createInitValues, setCreateInitValues] = useState<FormatFormList[]>();

  const handleCreateModalCancel = useCallback(() => {
    setCreateInitValues([]);
    setOpen(false);
  }, []);

  const handleCreateModalConfirm = useCallback(
    async (values: CreateFormatFormValues) => {
      // info 先确认 FFmpeg 可用，避免任务入队后才因缺少二进制失败
      if (!(await ensureFfmpeg())) {
        return;
      }
      const list = values[CreateFormatFormName.VideoList] as FormatFormList[];

      const exportPath = values[CreateFormatFormName.ExportPath];

      const createList: VideoTaskRequest[] = list.map((item) => {
        return {
          ...item,
          exportPath,
          formatType: item[
            CreateFormatFormName.FormatType
          ] as FormatVideoSelectType,
        };
      });

      await createTask({
        data: createList,
      });

      success('操作成功');
      onRefreshTaskList();
      handleCreateModalCancel();
    },
    [createTask, ensureFfmpeg, handleCreateModalCancel, onRefreshTaskList, success],
  );

  const handleOpenModel = useCallback((list?: FormatFormList[]) => {
    setCreateInitValues(list);
    setOpen(true);
  }, []);

  const handleRegisterListen = useCallback(() => {
    return window.electron?.ipcRenderer.once(
      IpcMainKey.VideoTaskFormatListen,
      async () => {
        onRefreshTaskList();
        handleRegisterListen();
      },
    );
  }, [onRefreshTaskList]);

  useEffect(() => {
    handleRegisterListen();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Wrapper id={WrapperID} action={action}>
      <WindowWrapperConfigProvider id={WrapperID}>
        <HeaderAction onOpenModal={handleOpenModel} />
        <FormatBodyList onOpenModal={handleOpenModel} />
        <FormatFooter />
        <CreateFormatModal
          initValues={createInitValues}
          open={open}
          onCancel={handleCreateModalCancel}
          onConfirm={handleCreateModalConfirm}
          loading={loading || statusLoading}
        />
      </WindowWrapperConfigProvider>
    </Wrapper>
  );
};

const Wrapper = styled(WinContentWrapper)`
  padding: 0 20px;
  background-color: ${Color.White};
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;
