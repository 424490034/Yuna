import React from 'react';
import styled from 'styled-components';
import { SortableOptions } from './consts/sortable';
import { SortableCard } from './components/SortableCard';
import { useSortableState } from './hook/useSortableState';

export const BackLogCard = () => {
  const [sortableData, handleUpdateSortableList] = useSortableState();

  return (
    <Wrapper>
      <TitleWrapper>
        <span>待办事项</span>
        <span></span>
      </TitleWrapper>
      <ContentWrapper className="win11Scroll">
        {SortableOptions.map((item) => {
          return (
            <SortableCard
              key={item.value}
              label={item.label}
              value={item.value}
              list={sortableData[item.value]}
              handleUpdateList={handleUpdateSortableList}
            />
          );
        })}
      </ContentWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  overflow-x: auto;

  display: flex;
  flex-direction: column;
  background-color: #ebecee;
`;

const TitleWrapper = styled.div`
  font-size: 0.875rem;
  padding: 0 24px;
  display: flex;
  align-items: center;
  height: 40px;
  justify-content: space-between;
`;

const ContentWrapper = styled.div`
  flex: 1;
  display: flex;
  padding: 0 24px;
  padding-bottom: 5px;
`;
