import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Button, Input, Select } from 'antd';
import { SettingOutlined } from '@ant-design/icons';
import { useKnowledgeBaseStoreContext } from '../providers/useKnowledgeBaseStore';
import { Color } from '../../../../../styles/Color';
import { useAIKnowledgeRestore } from '../../../../../apis/ai/knowledge';
import { useMessage } from '../../../../../hooks/useMessage';
import { Modal } from '../../../../../components/Modal';

const { Search } = Input;

// info 知识库头部组件，提供搜索与新建入口
export const KnowledgeHeader = ({
  onOpenVectorModelManager,
}: {
  onOpenVectorModelManager: () => void;
}) => {
  const {
    searchName,
    onUpdateSearchName,
    onUpdateEditingItem,
    onUpdateModalOpen,
    list,
    refresh,
  } = useKnowledgeBaseStoreContext();

  const [, restoreKnowledge] = useAIKnowledgeRestore();
  const { success, error: showError } = useMessage('ai-content-wrapper');

  // info 恢复弹窗状态
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreSourceId, setRestoreSourceId] = useState<number | undefined>();
  const [restoreLoading, setRestoreLoading] = useState(false);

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

  // info 恢复知识库
  const handleRestore = useCallback(async () => {
    if (!restoreSourceId) return;
    setRestoreLoading(true);
    try {
      await restoreKnowledge({
        data: { sourceBaseId: restoreSourceId },
      });
      success('知识库恢复成功');
      setRestoreOpen(false);
      refresh();
    } catch (err) {
      showError(`恢复失败: ${String(err)}`);
    } finally {
      setRestoreLoading(false);
    }
  }, [restoreSourceId, restoreKnowledge, success, showError, refresh]);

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
        <Button onClick={() => setRestoreOpen(true)} shape="round" size="large">
          恢复知识库
        </Button>
        <Button
          onClick={onOpenVectorModelManager}
          shape="round"
          size="large"
          icon={<SettingOutlined />}
        >
          向量模型管理
        </Button>
        <Button
          type="primary"
          onClick={handleCreate}
          shape="round"
          size="large"
        >
          新建知识库
        </Button>
      </Actions>

      {/* info 恢复知识库弹窗 */}
      <Modal
        title="恢复知识库"
        open={restoreOpen}
        onOk={handleRestore}
        onCancel={() => setRestoreOpen(false)}
        confirmLoading={restoreLoading}
        okText="恢复"
        cancelText="取消"
        getContainer={() => document.getElementById('ai-content-wrapper')!}
      >
        <Select
          value={restoreSourceId}
          onChange={(val) => setRestoreSourceId(val)}
          placeholder="选择要恢复的知识库"
          style={{ width: '100%' }}
          options={list.map((item) => ({
            label: item.name,
            value: item.id,
          }))}
        />
      </Modal>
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
