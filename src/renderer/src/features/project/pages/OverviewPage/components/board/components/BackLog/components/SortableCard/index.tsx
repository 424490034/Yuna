import React from 'react';
import { ReactSortable } from 'react-sortablejs';
import styled from 'styled-components';
import { SortableItem, SortableKeys } from '../../consts/sortable';
import { BasicsCard } from './BasicsCard';

type SortableCardProps = {
  label: string;
  value: SortableKeys;
  list: SortableItem[];
  handleUpdateList: (sortKey: SortableKeys, list: SortableItem[]) => void;
};

export const SortableCard = ({
  label,
  value,
  list,
  handleUpdateList,
}: SortableCardProps) => {
  return (
    <EntityWrapper>
      <Title>
        {label} {list?.length ? `- ${list.length}` : ''}
      </Title>
      <Content>
        <ReactSortable
          className="react-sort-wrapper win11Scroll"
          tag="div"
          group={{
            name: value,
            pull: true,
            put: true,
          }}
          style={{
            overflowX: 'hidden',
          }}
          sort
          list={list}
          forceFallback
          setList={(data) => {
            handleUpdateList(value, data);
          }}
        >
          {list.map((item) => (
            <BasicsCard item={item} key={item.id} />
          ))}
        </ReactSortable>
      </Content>
    </EntityWrapper>
  );
};

const EntityWrapper = styled.div`
  border: solid 1px #eee;
  margin-right: 8px;
  max-width: 328px;
  flex: 1;
  display: flex;
  flex-direction: column;
  background-color: #fafafa;
  position: relative;
  border-radius: 8px;
`;

const Title = styled.div`
  font-size: 14px;
  width: 328px;
  min-width: 320px;
  padding: 0 20px;
  overflow: hidden;
  border-right: solid 1px #eee;
  color: #333;
  line-height: 48px;
  border-bottom: solid 1px #eee;
`;

const Content = styled.div`
  width: 328px;
  border-right: 1px solid #eee;
  overflow-y: auto;
  overflow-x: hidden;
  height: 100%;
  flex: 1;
  padding-left: 8px;
  border-radius: 8px;

  & .react-sort-wrapper {
    height: 100%;
  }

  & .dragged-item img {
    opacity: 1 !important;
    border: 3px solid gray;
  }

  & .dragged-item {
    opacity: 1 !important;
    z-index: 1070;
  }

  /* 排序容器的轮廓 */
  & .sortable-chosen {
    &::before {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      right: 0;
      pointer-events: none;
      content: ' ';
      border: 2px solid #2c68ff40;
    }
  }
`;
