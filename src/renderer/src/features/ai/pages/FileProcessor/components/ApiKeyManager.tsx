import React, { useState } from 'react';
import { Input, Button, List, Space } from 'antd';
import { DeleteOutlined, PlusOutlined, KeyOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { Color } from '../../../../../styles/Color';

interface ApiKeyManagerProps {
  keys: string[];
  onChange: (keys: string[]) => void;
}

/** API Key 列表管理组件 */
export const ApiKeyManager: React.FC<ApiKeyManagerProps> = ({
  keys,
  onChange,
}) => {
  const [newKey, setNewKey] = useState('');

  /** 添加新 Key */
  const handleAdd = () => {
    if (!newKey.trim()) return;
    onChange([...keys, newKey.trim()]);
    setNewKey('');
  };

  /** 删除 Key */
  const handleRemove = (index: number) => {
    const updated = keys.filter((_, i) => i !== index);
    onChange(updated);
  };

  /** 遮罩 Key 显示 */
  const maskKey = (key: string): string => {
    if (key.length <= 8) return '***';
    return key.slice(0, 4) + '****' + key.slice(-4);
  };

  return (
    <Container>
      <List
        size="small"
        dataSource={keys}
        locale={{ emptyText: '暂无 API Key' }}
        renderItem={(key, index) => (
          <ListItem>
            <KeyIcon />
            <KeyText>{maskKey(key)}</KeyText>
            <DeleteButton
              type="text"
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleRemove(index)}
            />
          </ListItem>
        )}
      />
      <AddRow>
        <Input.Password
          placeholder="输入新的 API Key"
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
          onPressEnter={handleAdd}
          size="small"
        />
        <Button
          type="primary"
          size="small"
          icon={<PlusOutlined />}
          onClick={handleAdd}
          disabled={!newKey.trim()}
        >
          添加
        </Button>
      </AddRow>
    </Container>
  );
};

const Container = styled.div`
  margin-top: 8px;
`;

const ListItem = styled(List.Item)`
  display: flex !important;
  align-items: center;
  gap: 8px;
  padding: 4px 0 !important;
`;

const KeyIcon = styled(KeyOutlined)`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
`;

const KeyText = styled.span`
  flex: 1;
  font-size: ${FontSize.XSmall};
  font-family: monospace;
  color: ${Color.TextPrimary};
`;

const DeleteButton = styled(Button)`
  flex-shrink: 0;
`;

const AddRow = styled(Space)`
  display: flex;
  margin-top: 8px;
  width: 100%;
`;
