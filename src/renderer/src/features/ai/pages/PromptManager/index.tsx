// info Prompt 管理器主页面
// info 展示已创建的 Prompt 列表，支持搜索、创建、编辑、删除

import React, { useMemo } from 'react';
import { Input, Button, Empty, Spin, Alert } from 'antd';
import {
  SearchOutlined,
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { usePrompts } from './hooks/usePrompts';
import { PromptEditDialog } from './components/PromptEditDialog';
import type { Prompt } from './types';

const PageContainer = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 20px;
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
  gap: 12px;
`;

const SearchInput = styled(Input)`
  max-width: 320px;
  background: #2a2a2a;
  border-color: #444;
  color: #e0e0e0;
  &:hover,
  &:focus {
    border-color: #85abfb;
  }
`;

const ListContainer = styled.div`
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const PromptCard = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
  &:hover {
    border-color: #85abfb;
    background: #222;
  }
`;

const PromptInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

const PromptTitle = styled.div`
  font-size: 14px;
  font-weight: 500;
  color: #e0e0e0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const PromptSummary = styled.div`
  font-size: 12px;
  color: #888;
  margin-top: 2px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
`;

const ActionButtons = styled.div`
  display: flex;
  gap: 4px;
  flex-shrink: 0;
`;

const ActionBtn = styled(Button)`
  color: #888;
  &:hover {
    color: #85abfb;
    border-color: #85abfb;
  }
`;

const DeleteBtn = styled(ActionBtn)`
  &:hover {
    color: #ff4d4f;
    border-color: #ff4d4f;
  }
`;

// info 获取内容摘要
function getPromptSummary(prompt: Prompt): string {
  return prompt.content.replace(/\s+/g, ' ').trim();
}

export const PromptManagerPage: React.FC = () => {
  const {
    search,
    setSearch,
    editPrompt,
    editDialogOpen,
    saving,
    listResult,
    openCreate,
    openEdit,
    closeEdit,
    save,
    handleDelete,
    refresh,
  } = usePrompts();

  const { data: resData, loading, error } = listResult;

  // info 前端搜索过滤
  const filteredPrompts = useMemo(() => {
    const prompts = (resData?.data as Prompt[]) ?? [];
    if (!search.trim()) return prompts;
    const keyword = search.trim().toLowerCase();
    return prompts.filter(
      (p) =>
        p.title.toLowerCase().includes(keyword) ||
        p.content.toLowerCase().includes(keyword),
    );
  }, [resData, search]);

  return (
    <PageContainer>
      <Header>
        <SearchInput
          placeholder="搜索 Prompt..."
          prefix={<SearchOutlined style={{ color: '#888' }} />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          allowClear
        />
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={openCreate}
          style={{ background: '#85ABFB', borderColor: '#85ABFB' }}
        >
          添加 Prompt
        </Button>
      </Header>

      {error ? (
        <Alert
          type="error"
          message="加载失败"
          description={error?.message || '请求失败'}
          action={
            <Button size="small" onClick={refresh}>
              重试
            </Button>
          }
          showIcon
        />
      ) : loading ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Spin tip="加载中..." />
        </div>
      ) : filteredPrompts.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Empty
            description={
              search.trim()
                ? '未找到匹配的 Prompt'
                : '暂无 Prompt，点击上方按钮添加'
            }
          />
        </div>
      ) : (
        <ListContainer>
          {filteredPrompts.map((prompt) => (
            <PromptCard key={prompt.id} onClick={() => openEdit(prompt)}>
              <PromptInfo>
                <PromptTitle>{prompt.title}</PromptTitle>
                <PromptSummary>{getPromptSummary(prompt)}</PromptSummary>
              </PromptInfo>
              <ActionButtons onClick={(e) => e.stopPropagation()}>
                <ActionBtn
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => openEdit(prompt)}
                />
                <DeleteBtn
                  type="text"
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={() => handleDelete(prompt)}
                />
              </ActionButtons>
            </PromptCard>
          ))}
        </ListContainer>
      )}

      <PromptEditDialog
        open={editDialogOpen}
        prompt={editPrompt}
        saving={saving}
        onSave={save}
        onCancel={closeEdit}
      />
    </PageContainer>
  );
};

export default PromptManagerPage;
