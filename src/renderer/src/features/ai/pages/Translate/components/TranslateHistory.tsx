// info 翻译历史记录侧边栏组件
// info 使用 Drawer 组件展示翻译历史，支持搜索、复用、删除、清空
import React, { useCallback, useMemo, useState } from 'react';
import { Button, Empty, Input, List, message, Tooltip } from 'antd';
import { DeleteOutlined, ClearOutlined } from '@ant-design/icons';
import { Drawer } from '../../../../../components/Drawer';
import { getLanguageLabel } from '../utils/language';
import type { TranslateHistoryItem } from '../hooks/useTranslateHistory';

// info 组件 Props
interface TranslateHistoryProps {
  open: boolean;
  onClose: () => void;
  items: TranslateHistoryItem[];
  loading: boolean;
  onSelect: (item: TranslateHistoryItem) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onRefresh: () => void;
  _onRefresh?: never;
}

// info 翻译历史记录侧边栏组件
export const TranslateHistory: React.FC<TranslateHistoryProps> = ({
  open,
  onClose,
  items,
  loading,
  onSelect,
  onDelete,
  onClear,
  _onRefresh,
}) => {
  // info 搜索关键词
  const [searchText, setSearchText] = useState('');

  // info 过滤后的历史记录
  const filteredItems = useMemo(() => {
    if (!searchText.trim()) return items;
    const keyword = searchText.toLowerCase();
    return items.filter(
      (item) =>
        item.sourceText.toLowerCase().includes(keyword) ||
        item.targetText.toLowerCase().includes(keyword),
    );
  }, [items, searchText]);

  // info 选择历史记录
  const handleSelect = useCallback(
    (item: TranslateHistoryItem) => {
      onSelect(item);
      onClose();
    },
    [onSelect, onClose],
  );

  // info 删除单条历史记录
  const handleDelete = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.stopPropagation();
      onDelete(id);
      message.success('已删除');
    },
    [onDelete],
  );

  // info 清空所有历史记录
  const handleClear = useCallback(() => {
    onClear();
    message.success('已清空所有历史记录');
  }, [onClear]);

  return (
    <Drawer
      title="翻译历史"
      open={open}
      onClose={onClose}
      width={400}
      extra={
        items.length > 0 ? (
          <Tooltip title="清空全部">
            <Button
              size="small"
              type="text"
              icon={<ClearOutlined />}
              onClick={handleClear}
            />
          </Tooltip>
        ) : null
      }
    >
      <Input.Search
        placeholder="搜索历史记录..."
        value={searchText}
        onChange={(e) => setSearchText(e.target.value)}
        style={{ marginBottom: 12 }}
        allowClear
      />
      {filteredItems.length === 0 ? (
        <Empty description={searchText ? '未找到匹配记录' : '暂无翻译历史'} />
      ) : (
        <List
          dataSource={filteredItems}
          loading={loading}
          renderItem={(item) => (
            <List.Item
              onClick={() => handleSelect(item)}
              style={{ cursor: 'pointer', padding: '8px 0' }}
              actions={[
                <Button
                  key="delete"
                  type="text"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={(e) => handleDelete(e, item.id)}
                />,
              ]}
            >
              <List.Item.Meta
                title={
                  <span style={{ fontSize: 12, color: '#888' }}>
                    {getLanguageLabel(item.sourceLanguage)} → {getLanguageLabel(item.targetLanguage)}
                  </span>
                }
                description={
                  <div>
                    <div
                      style={{
                        fontSize: 13,
                        color: '#333',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        marginBottom: 4,
                      }}
                    >
                      {item.sourceText}
                    </div>
                    <div
                      style={{
                        fontSize: 13,
                        color: '#666',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.targetText}
                    </div>
                  </div>
                }
              />
            </List.Item>
          )}
        />
      )}
    </Drawer>
  );
};