import React, { useMemo } from 'react';
import styled from 'styled-components';
import { TaskItem } from './TaskItem';
import { useShareFolderStoreContext } from '../../../../providers/useShareFolderStore';
import { Empty } from '../../../../../../components/Empty';

export const TaskListCard = () => {
  const { taskData } = useShareFolderStoreContext();

  const list = useMemo(() => {
    if (taskData && taskData.list.length > 0) {
      return taskData.list;
    }
    return [];
  }, [taskData]);

  return (
    <TaskListWrapper className="win11Scroll">
      {list.length > 0 ? (
        list?.map((item) => <TaskItem key={item.id} item={item} />)
      ) : (
        <Empty title="暂无数据" />
      )}
    </TaskListWrapper>
  );
};

const TaskListWrapper = styled.div`
  padding: 20px;
  flex: 1;
  overflow-y: auto;
`;
