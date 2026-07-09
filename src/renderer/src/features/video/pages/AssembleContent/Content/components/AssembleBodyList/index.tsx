import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Button, Card, Space, Tag } from 'antd';
import {
  useComposeTaskQuery,
  useComposeStart,
  useComposeTaskDel,
  useComposeTaskEdit,
} from '../../../../../apis/compose';
import { ComposeTask } from '../../../../../../../../../main/utils/nodeServer/types/video/compose';
import {
  VideoTaskStatus,
  VideoTaskStatusDict,
} from '../../../../../../../../../main/utils/nodeServer/types/video/taskStatus';
import { useSocketPost } from '../../../../../../../hooks/useSocketPost';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useProjectOpenExplorer } from '../../../../../../../apis/basicsOrder';
import { EditAssembleModal } from '../EditAssembleModal';

type Props = { onOpenModal: () => void };

export const AssembleBodyList: React.FC<Props> = ({ onOpenModal }) => {
  const [{ data }, query] = useComposeTaskQuery();
  const [{ loading: starting }, start] = useComposeStart();
  const [uuid, setUuid] = useState<string>();
  const [{ data: socketData }, { debouncedLogoutOffSocket }] = useSocketPost<
    { uuid: string; progress: number; status: VideoTaskStatus },
    { uuid: string }
  >({
    auto: !!uuid,
    url: NodeIPCServerUrl.VideoComposeProgress,
    data: { uuid: uuid || '' },
    isAutoEnd: true,
  });
  const [{ loading: delLoading }, delTask] = useComposeTaskDel();
  const [{ loading: editLoading }, editTask] = useComposeTaskEdit();
  const [, openExplorer] = useProjectOpenExplorer();
  const [editOpen, setEditOpen] = useState(false);
  const [selected, setSelected] = useState<ComposeTask>();

  const list = useMemo<ComposeTask[]>(() => data?.list || [], [data]);

  const refresh = useCallback(() => {
    query({ data: {} });
  }, [query]);

  useEffect(() => {
    refresh();
    return () => {
      debouncedLogoutOffSocket();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStart = useCallback(
    async (id: string) => {
      const { data: res } = await start({ data: { id } });
      setUuid(res?.uuid);
    },
    [start],
  );

  const handleDel = useCallback(
    async (id: string) => {
      await delTask({ data: { id } });
      refresh();
    },
    [delTask, refresh],
  );

  const handleEdit = useCallback((task: ComposeTask) => {
    setSelected(task);
    setEditOpen(true);
  }, []);

  const handleEditConfirm = useCallback(
    async (values: Partial<ComposeTask>) => {
      if (!selected?.id) return;
      await editTask({ data: { id: selected.id, ...values } });
      setEditOpen(false);
      refresh();
    },
    [editTask, refresh, selected],
  );

  const handleOpenExport = useCallback(
    async (p: string) => {
      await openExplorer({ data: { projectLocalPath: p } });
    },
    [openExplorer],
  );

  return (
    <Space direction={'vertical'} style={{ width: '100%' }}>
      <Space>
        <Button type={'primary'} onClick={onOpenModal}>
          创建任务
        </Button>
        <Button onClick={refresh}>刷新</Button>
      </Space>
      {list.map((item) => (
        <Card
          key={item.id}
          title={item.name || item.rename}
          extra={<Tag>{VideoTaskStatusDict[item.status]}</Tag>}
        >
          <Space>
            <Button
              type={'primary'}
              loading={starting}
              onClick={() => handleStart(item.id)}
            >
              开始
            </Button>
            <Tag
              color={
                socketData?.uuid && socketData?.uuid === uuid
                  ? 'blue'
                  : undefined
              }
            >
              进度：{socketData?.progress || 0}%
            </Tag>
            <Button
              onClick={() => handleEdit(item)}
              disabled={item.status === VideoTaskStatus.Formating}
            >
              编辑
            </Button>
            <Button
              danger
              loading={delLoading}
              onClick={() => handleDel(item.id)}
              disabled={item.status === VideoTaskStatus.Formating}
            >
              删除
            </Button>
            <Button onClick={() => handleOpenExport(item.exportPath)}>
              打开导出目录
            </Button>
          </Space>
        </Card>
      ))}
      <EditAssembleModal
        open={editOpen}
        loading={editLoading}
        task={selected}
        onCancel={() => setEditOpen(false)}
        onConfirm={handleEditConfirm}
      />
    </Space>
  );
};

export default AssembleBodyList;
