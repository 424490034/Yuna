// info SessionsPopover — 历史会话列表弹窗（搜索 + 滚动列表 + 删除/重命名）
// info 与 ConversationToolbar 配合使用，在历史会话 icon 点击时展开

import { useState, useCallback, useDeferredValue, useRef, useEffect, type JSX } from 'react';
import { Input, Popconfirm, type InputRef } from 'antd';
import {
  SearchOutlined,
  DeleteOutlined,
  EditOutlined,
  ClearOutlined,
} from '@ant-design/icons';
import {
  PopoverContainer,
  SearchWrapper,
  PopoverFooter,
  SessionList,
  SessionItem,
  SessionItemContent,
  SessionItemTitle,
  SessionItemMeta,
  SessionItemActions,
  EmptyHint,
  LoadingHint,
} from '../styles';

// info 会话列表项（轻量元数据）
export interface SessionsPopoverItem {
  id: string;
  title: string;
  lastActiveAt: number;
  messageCount: number;
}

// info Popover 组件 Props
interface SessionsPopoverProps {
  sessions: SessionsPopoverItem[];
  activeSessionId: string | null;
  loading: boolean;
  onSelect: (id: string) => void;
  onDelete?: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  onClearAll?: () => void;
}

// info 格式化相对时间
function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diffMs = now - timestamp;
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} 天前`;

  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth} 个月前`;

  return `${Math.floor(diffMonth / 12)} 年前`;
}

export function SessionsPopover(props: SessionsPopoverProps): JSX.Element {
  const { sessions, activeSessionId, loading, onSelect, onDelete, onRename, onClearAll } = props;

  // info 搜索关键词
  const [searchText, setSearchText] = useState('');
  const deferredSearchText = useDeferredValue(searchText);

  // info 正在重命名的会话 id
  const [editingId, setEditingId] = useState<string | null>(null);
  // info 重命名输入框值
  const [editValue, setEditValue] = useState('');
  const editInputRef = useRef<InputRef>(null);

  // info 焦点自动到输入框
  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
    }
  }, [editingId]);

  // info 客户端过滤（AND 逻辑）
  const filteredSessions = sessions.filter((s) => {
    if (!deferredSearchText) return true;
    const kw = deferredSearchText.toLowerCase();
    return s.title.toLowerCase().includes(kw);
  });

  // info 搜索变更
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchText(e.target.value);
    },
    [],
  );

  // info 开始重命名
  const startRename = useCallback(
    (id: string, currentTitle: string) => {
      setEditingId(id);
      setEditValue(currentTitle);
    },
    [],
  );

  // info 确认重命名
  const confirmRename = useCallback(
    (id: string) => {
      const trimmed = editValue.trim();
      if (trimmed && onRename) {
        onRename(id, trimmed);
      }
      setEditingId(null);
      setEditValue('');
    },
    [editValue, onRename],
  );

  // info 取消重命名
  const cancelRename = useCallback(() => {
    setEditingId(null);
    setEditValue('');
  }, []);

  // info 选择会话
  const handleSelect = useCallback(
    (id: string) => {
      onSelect(id);
    },
    [onSelect],
  );

  // info 删除会话
  const handleDelete = useCallback(
    (id: string) => {
      onDelete?.(id);
    },
    [onDelete],
  );

  return (
    <PopoverContainer>
      {/* info 搜索栏 */}
      <SearchWrapper>
        <Input
          size="small"
          placeholder="搜索会话..."
          prefix={<SearchOutlined style={{ color: 'inherit', fontSize: 12 }} />}
          value={searchText}
          onChange={handleSearchChange}
          allowClear
          variant="filled"
        />
      </SearchWrapper>

      {/* info 会话列表 */}
      {loading ? (
        <LoadingHint>加载中...</LoadingHint>
      ) : filteredSessions.length === 0 ? (
        <EmptyHint>
          {searchText ? '无匹配的会话' : '暂无历史会话'}
        </EmptyHint>
      ) : (
        <SessionList>
          {filteredSessions.map((session) => {
            const isActive = session.id === activeSessionId;
            const isEditing = session.id === editingId;

            return (
              <SessionItem
                key={session.id}
                $active={isActive}
                onClick={() => !isEditing && handleSelect(session.id)}
              >
                <SessionItemContent>
                  {isEditing ? (
                    <Input
                      ref={editInputRef}
                      size="small"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onPressEnter={() => confirmRename(session.id)}
                      onBlur={() => cancelRename()}
                      onClick={(e) => e.stopPropagation()}
                      variant="filled"
                      style={{ height: 24, fontSize: 12 }}
                    />
                  ) : (
                    <SessionItemTitle title={session.title}>
                      {session.title || '新会话'}
                    </SessionItemTitle>
                  )}
                  <SessionItemMeta>
                    {formatRelativeTime(session.lastActiveAt)}
                    {session.messageCount > 0 && ` · ${session.messageCount} 条`}
                  </SessionItemMeta>
                </SessionItemContent>

                {/* info hover 操作按钮 */}
                {!isEditing && (
                  <SessionItemActions>
                    {onRename && (
                      <span
                        style={{ cursor: 'pointer', fontSize: 12, padding: '0 2px' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          startRename(session.id, session.title);
                        }}
                        title="重命名"
                      >
                        <EditOutlined />
                      </span>
                    )}
                    {onDelete && (
                      <Popconfirm
                        title="删除此会话？"
                        description="删除后无法恢复"
                        onConfirm={(e) => {
                          e?.stopPropagation?.();
                          handleDelete(session.id);
                        }}
                        onCancel={(e) => e?.stopPropagation?.()}
                        okText="删除"
                        cancelText="取消"
                        placement="left"
                      >
                        <span
                          style={{ cursor: 'pointer', fontSize: 12, padding: '0 2px', color: 'var(--error)' }}
                          onClick={(e) => e.stopPropagation()}
                          title="删除"
                        >
                          <DeleteOutlined />
                        </span>
                      </Popconfirm>
                    )}
                  </SessionItemActions>
                )}
              </SessionItem>
            );
          })}
        </SessionList>
      )}

      {/* info 底部清除全部 */}
      {onClearAll && sessions.length > 0 && (
        <PopoverFooter>
          <Popconfirm
            title="清除全部会话？"
            description="将删除所有历史会话，此操作不可恢复"
            onConfirm={() => onClearAll()}
            okText="全部清除"
            cancelText="取消"
            placement="topRight"
          >
            <span
              style={{
                cursor: 'pointer',
                fontSize: 12,
                color: 'var(--error)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="清除全部会话"
              onClick={(e) => e.stopPropagation()}
            >
              <ClearOutlined />
              <span>清除全部</span>
            </span>
          </Popconfirm>
        </PopoverFooter>
      )}
    </PopoverContainer>
  );
}