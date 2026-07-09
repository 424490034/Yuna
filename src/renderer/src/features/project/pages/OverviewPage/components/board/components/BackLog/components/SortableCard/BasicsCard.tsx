import React, { useCallback } from 'react';
import { SortableItem } from '../../consts/sortable';
import styled from 'styled-components';
import { PriorityStatusColor } from '../../consts/sortableStatus';

type BasicsCardProps = {
  item: SortableItem;
  className?: string;
};

export const BasicsCard = ({ item }: BasicsCardProps) => {
  const priorityColor = item.priorityStatus
    ? PriorityStatusColor[item.priorityStatus]
    : '';

  const handleClick = useCallback(() => {
    return;
  }, []);

  return (
    <Wrapper key={item.compName}>
      <ContentWrapper onClick={handleClick}>
        <PriorityWrapper
          style={{
            background: priorityColor,
          }}
        />
        {item.compName}
      </ContentWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  min-height: 100px;
  margin-top: 8px;
  display: flex;
  width: 304px;
  border-radius: 2px;
  background: #fff;
  cursor: pointer;
  border: solid 1px #eee;
  margin-right: 8px;
`;

const ContentWrapper = styled.div`
  position: relative;
  flex: 1;
  padding: 12px 12px 6px;
`;

const PriorityWrapper = styled.div`
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 3px;
  border-radius: 3px;
`;
