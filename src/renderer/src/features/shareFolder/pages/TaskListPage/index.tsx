import React from 'react';
import styled from 'styled-components';
import { TaskListCard } from './components/TaskListCard';
import { TaskHeader } from './components/TaskHeader';

export const TaskListPage = () => {
  return (
    <Wrapper>
      <TaskHeader title="共享列表" isActions />
      <TaskListCard />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  position: relative;
  z-index: 5;
  display: flex;
  flex-direction: column;
`;
