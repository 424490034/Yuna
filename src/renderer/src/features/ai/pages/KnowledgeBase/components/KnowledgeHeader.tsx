import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Button, Input } from 'antd';
import { useKnowledgeBaseStoreContext } from '../providers/useKnowledgeBaseStore';
import { Color } from '../../../../../styles/Color';

const { Search } = Input;

// info 知识库头部组件，提供搜索与新建入口
export const KnowledgeHeader = () => {
  const {
    searchName,
    onUpdateSearchName,
    onUpdateEditingItem,
    onUpdateModalOpen,
  } = useKnowledgeBaseStoreContext();

  // info 打开新建知识库弹窗
  const handleCreate = useCallback(() => {
    onUpdateEditingItem(undefined);
    onUpdateModalOpen(true);
  }, [onUpdateEditingItem, onUpdateModalOpen]);

  // info 搜索知识库
  const handleSearch = useCallback(
    (value: string) => {
      onUpdateSearchName(value);
    },
    [onUpdateSearchName],
  );

  return (
    <HeaderContainer>
      <Title>乐享AI知识库</Title>
      <Actions>
        <Search
          value={searchName}
          placeholder="搜索"
          allowClear
          onChange={(e) => handleSearch(e.target.value)}
          onSearch={handleSearch}
          style={{
            width: 260,
          }}
          className="mac-search"
        />
        <Button
          type="primary"
          onClick={handleCreate}
          shape="round"
          size="large"
        >
          新建知识库
        </Button>
      </Actions>
    </HeaderContainer>
  );
};

const HeaderContainer = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 24px 32px 16px;

  .mac-search .ant-input-affix-wrapper {
    border-top-left-radius: 20px;
    border-bottom-left-radius: 20px;
    border: 1px solid rgba(0, 0, 0, 0.1);
    background: rgba(255, 255, 255, 0.6);
    backdrop-filter: blur(10px);
  }

  .mac-search .ant-input {
    background: transparent;
  }
`;

const Title = styled.div`
  font-size: 28px;
  font-weight: 700;
  color: ${Color.TextColor};
  font-family:
    -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial,
    sans-serif;
  letter-spacing: -0.5px;
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;
