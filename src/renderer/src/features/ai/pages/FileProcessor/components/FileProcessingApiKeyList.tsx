// info API Key 列表管理弹窗
// info 支持编辑、复制、删除确认、智能遮罩

import React, { useState, useCallback, useEffect } from 'react';
import styled from 'styled-components';
import { Button, Input, Modal, Space, Tooltip, Empty, Typography } from 'antd';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import {
  PlusOutlined,
  EditOutlined,
  CopyOutlined,
  DeleteOutlined,
  CheckOutlined,
  CloseOutlined,
  KeyOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { maskApiKey } from '../utils/fileProcessingApiKeys';

const { Text } = Typography;

const KeyList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 400px;
  overflow-y: auto;
`;

const KeyItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 8px;
  background: ${Color.BackgroundSecondary};
  gap: 8px;
`;

const KeyValue = styled.span`
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const KeyInput = styled(Input)`
  flex: 1;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
  font-size: ${FontSize.Small};
`;

const ActionButton = styled(Button)`
  font-size: ${FontSize.Small};
`;

const EmptyWrapper = styled.div`
  padding: 40px 0;
`;

const TitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Medium};
  font-weight: 500;
  color: ${Color.TextColor};
`;

interface FileProcessingApiKeyListProps {
  open: boolean;
  keys: string[];
  processorName: string;
  apiKeyWebsite?: string;
  onSave: (keys: string[]) => Promise<void>;
  onCancel: () => void;
}

export const FileProcessingApiKeyList: React.FC<FileProcessingApiKeyListProps> = ({
  open,
  keys,
  processorName,
  apiKeyWebsite,
  onSave,
  onCancel,
}) => {
  const [items, setItems] = useState<Array<{ key: string; editing: boolean; editValue: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  // 初始化列表
  useEffect(() => {
    if (open) {
      setItems(keys.map((k) => ({ key: k, editing: false, editValue: k })));
      setNewKey('');
      setError(null);
    }
  }, [open, keys]);

  /** 开始编辑 */
  const handleStartEdit = useCallback((index: number) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index ? { ...item, editing: true, editValue: item.key } : item,
      ),
    );
    setError(null);
  }, []);

  /** 取消编辑 */
  const handleCancelEdit = useCallback((index: number) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index ? { ...item, editing: false, editValue: item.key } : item,
      ),
    );
    setError(null);
  }, []);

  /** 更新编辑中的值 */
  const handleEditValueChange = useCallback(
    (index: number, value: string) => {
      setItems((prev) =>
        prev.map((item, i) =>
          i === index ? { ...item, editValue: value } : item,
        ),
      );
      setError(null);
    },
    [],
  );

  /** 保存编辑 */
  const handleSaveEdit = useCallback(
    async (index: number) => {
      const item = items[index];
      if (!item || !item.editValue.trim()) {
        setError('API Key 不能为空');
        return;
      }

      const existingKeys = items.map((i) => i.key).filter((_, i) => i !== index);
      if (existingKeys.includes(item.editValue.trim())) {
        setError('API Key 已存在');
        return;
      }

      const newKeys = items.map((i, idx) =>
        idx === index ? item.editValue.trim() : i.key,
      );

      setSaving(true);
      try {
        await onSave(newKeys.filter(Boolean));
        setItems(
          newKeys.filter(Boolean).map((k) => ({ key: k, editing: false, editValue: k })),
        );
        setError(null);
      } finally {
        setSaving(false);
      }
    },
    [items, onSave],
  );

  /** 添加新 Key */
  const handleAddKey = useCallback(async () => {
    if (!newKey.trim()) {
      setError('请输入 API Key');
      return;
    }

    const trimmed = newKey.trim();
    if (items.some((i) => i.key === trimmed)) {
      setError('API Key 已存在');
      return;
    }

    const newKeys = [...items.map((i) => i.key), trimmed];

    setSaving(true);
    try {
      await onSave(newKeys);
      setItems([...items, { key: trimmed, editing: false, editValue: trimmed }]);
      setNewKey('');
      setError(null);
    } finally {
      setSaving(false);
    }
  }, [newKey, items, onSave]);

  /** 删除 Key（需确认） */
  const handleDeleteKey = useCallback(
    (index: number) => {
      const keyToDelete = items[index]?.key;
      Modal.confirm({
        title: '确认删除',
        content: `确定要删除 API Key "${maskApiKey(keyToDelete)}" 吗？`,
        okText: '删除',
        okType: 'danger',
        cancelText: '取消',
        onOk: async () => {
          const newKeys = items.filter((_, i) => i !== index).map((i) => i.key);
          setSaving(true);
          try {
            await onSave(newKeys);
            setItems(newKeys.map((k) => ({ key: k, editing: false, editValue: k })));
            setError(null);
          } finally {
            setSaving(false);
          }
        },
        getContainer: () => document.getElementById('window-container') ?? document.body,
      });
    },
    [items, onSave],
  );

  /** 复制 Key */
  const handleCopyKey = useCallback(async (key: string) => {
    try {
      await navigator.clipboard.writeText(key);
    } catch {
      // 静默处理
    }
  }, []);

  return (
    <Modal
      title={
        <TitleRow>
          <KeyOutlined />
          <span>{processorName} - API Key 管理</span>
        </TitleRow>
      }
      open={open}
      onCancel={onCancel}
      footer={null}
      width={520}
      getContainer={() => getAiWindowContainer()}
    >
      {apiKeyWebsite && (
        <div style={{ marginBottom: 16 }}>
          <Text type="secondary">
            如无 API Key，请前往{' '}
            <a href={apiKeyWebsite} target="_blank" rel="noopener noreferrer">
              {apiKeyWebsite}
            </a>{' '}
            获取
          </Text>
        </div>
      )}

      {error && (
        <div style={{ color: Color.Error, fontSize: FontSize.Small, marginBottom: 8 }}>
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <EmptyWrapper>
          <Empty description="暂无 API Key，请添加" />
        </EmptyWrapper>
      ) : (
        <KeyList>
          {items.map((item, index) => (
            <KeyItem key={index}>
              {item.editing ? (
                <>
                  <KeyInput
                    size="small"
                    value={item.editValue}
                    onChange={(e) => handleEditValueChange(index, e.target.value)}
                    onPressEnter={() => handleSaveEdit(index)}
                    placeholder="输入 API Key"
                    autoFocus
                  />
                  <ActionButton
                    size="small"
                    type="primary"
                    icon={<CheckOutlined />}
                    loading={saving}
                    onClick={() => handleSaveEdit(index)}
                  />
                  <ActionButton
                    size="small"
                    icon={<CloseOutlined />}
                    onClick={() => handleCancelEdit(index)}
                  />
                </>
              ) : (
                <>
                  <KeyValue title={item.key}>{maskApiKey(item.key)}</KeyValue>
                  <Space size={4}>
                    <Tooltip title="编辑">
                      <ActionButton
                        size="small"
                        type="text"
                        icon={<EditOutlined />}
                        onClick={() => handleStartEdit(index)}
                      />
                    </Tooltip>
                    <Tooltip title="复制">
                      <ActionButton
                        size="small"
                        type="text"
                        icon={<CopyOutlined />}
                        onClick={() => handleCopyKey(item.key)}
                      />
                    </Tooltip>
                    <Tooltip title="删除">
                      <ActionButton
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleDeleteKey(index)}
                      />
                    </Tooltip>
                  </Space>
                </>
              )}
            </KeyItem>
          ))}
        </KeyList>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <Input
          placeholder="输入新的 API Key"
          value={newKey}
          onChange={(e) => {
            setNewKey(e.target.value);
            setError(null);
          }}
          onPressEnter={handleAddKey}
          style={{ flex: 1 }}
        />
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={handleAddKey}
          loading={saving}
        >
          添加
        </Button>
      </div>
    </Modal>
  );
};