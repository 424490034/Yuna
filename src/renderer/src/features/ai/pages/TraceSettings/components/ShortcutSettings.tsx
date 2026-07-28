// info 快捷键设置页面
import React, { useState, useCallback } from 'react';
import styled from 'styled-components';
import { Card, Switch, Input, Button, message, Space, Tag, Tooltip } from 'antd';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 680px;
`;

const SectionTitle = styled.h3`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  margin: 0 0 4px;
`;

const SectionDesc = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 0 0 12px;
`;

const ShortcutCard = styled(Card)`
  .ant-card-body {
    padding: 12px 16px;
  }
`;

const ShortcutRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 40px;
`;

const ShortcutInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
`;

const ShortcutName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

const ShortcutDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const ShortcutInput = styled(Input)`
  width: 180px;
  text-align: center;
  font-family: 'SF Mono', 'Fira Code', monospace;
`;

const GroupTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  padding: 8px 0 4px;
  margin-top: 8px;
  border-bottom: 1px solid ${Color.BorderColorTwo};
`;

interface ShortcutBinding {
  id: string;
  name: string;
  description: string;
  keys: string;
  enabled: boolean;
  category: string;
}

const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  { id: 'new-chat', name: '新建对话', description: '快速开始新对话', keys: 'Ctrl+Shift+N', enabled: true, category: '对话' },
  { id: 'focus-input', name: '聚焦输入框', description: '快速跳转到消息输入框', keys: 'Ctrl+L', enabled: true, category: '对话' },
  { id: 'send-message', name: '发送消息', description: '发送当前输入的消息', keys: 'Enter', enabled: true, category: '对话' },
  { id: 'newline', name: '换行', description: '在输入框中插入换行', keys: 'Shift+Enter', enabled: true, category: '对话' },
  { id: 'search-chat', name: '搜索对话', description: '搜索历史对话记录', keys: 'Ctrl+Shift+F', enabled: true, category: '搜索' },
  { id: 'search-messages', name: '搜索消息', description: '搜索当前对话消息', keys: 'Ctrl+F', enabled: true, category: '搜索' },
  { id: 'toggle-sidebar', name: '切换侧边栏', description: '显示/隐藏侧边栏', keys: 'Ctrl+B', enabled: true, category: '窗口' },
  { id: 'toggle-fullscreen', name: '全屏切换', description: '切换全屏模式', keys: 'F11', enabled: true, category: '窗口' },
  { id: 'zoom-in', name: '放大', description: '放大界面显示', keys: 'Ctrl+=', enabled: true, category: '窗口' },
  { id: 'zoom-out', name: '缩小', description: '缩小界面显示', keys: 'Ctrl+-', enabled: true, category: '窗口' },
  { id: 'quick-assistant', name: '唤出快捷助手', description: '全局唤出快捷AI助手窗口', keys: 'Alt+Space', enabled: true, category: '快捷助手' },
  { id: 'clipboard-assistant', name: '剪贴板助手', description: '打开剪贴板AI助手', keys: 'Alt+Shift+V', enabled: false, category: '快捷助手' },
  { id: 'screenshot', name: '截图', description: '截取屏幕并发送给AI', keys: 'Ctrl+Shift+A', enabled: true, category: '工具' },
  { id: 'translate', name: '翻译', description: '快速翻译选中文本', keys: 'Alt+T', enabled: true, category: '工具' },
];

/** 快捷键设置内容组件 */
export const ShortcutSettings: React.FC = () => {
  const [shortcuts, setShortcuts] = useState<ShortcutBinding[]>(DEFAULT_SHORTCUTS);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingKeys, setEditingKeys] = useState('');

  const groupedShortcuts = React.useMemo(() => {
    const groups: Record<string, ShortcutBinding[]> = {};
    for (const s of shortcuts) {
      if (!groups[s.category]) groups[s.category] = [];
      groups[s.category].push(s);
    }
    return groups;
  }, [shortcuts]);

  const handleToggle = useCallback((id: string, checked: boolean) => {
    setShortcuts((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: checked } : s)));
  }, []);

  const handleStartEdit = useCallback((id: string, currentKeys: string) => {
    setEditingId(id);
    setEditingKeys(currentKeys);
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    if (e.key === 'Control' || e.key === 'Alt' || e.key === 'Shift' || e.key === 'Meta') {
      setEditingKeys(parts.join('+'));
      return;
    }
    const keyMap: Record<string, string> = {
      ' ': 'Space',
      'Enter': 'Enter',
      'Tab': 'Tab',
      'Escape': 'Esc',
      'Delete': 'Delete',
      'Backspace': 'Backspace',
      'ArrowUp': '\u2191',
      'ArrowDown': '\u2193',
      'ArrowLeft': '\u2190',
      'ArrowRight': '\u2192',
    };
    const key = keyMap[e.key] || e.key;
    if (parts.length === 0) return;
    parts.push(key);
    const shortcut = parts.join('+');
    setEditingKeys(shortcut);
    setShortcuts((prev) => prev.map((s) => (s.id === id ? { ...s, keys: shortcut } : s)));
    setEditingId(null);
    message.success(`快捷键已更新: ${shortcut}`);
  }, []);

  const handleReset = useCallback(() => {
    setShortcuts(DEFAULT_SHORTCUTS);
    message.success('快捷键已重置为默认值');
  }, []);

  const handleSave = useCallback(() => {
    message.success('快捷键配置已保存');
  }, []);

  return (
    <Wrapper>
      <SectionTitle>快捷键</SectionTitle>
      <SectionDesc>自定义 AI 助手的键盘快捷键，提升操作效率</SectionDesc>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 4 }}>
        <Button size="small" onClick={handleReset}>
          重置默认
        </Button>
        <Button type="primary" size="small" onClick={handleSave}>
          保存配置
        </Button>
      </div>

      {Object.entries(groupedShortcuts).map(([category, items]) => (
        <React.Fragment key={category}>
          <GroupTitle>{category}</GroupTitle>
          <ShortcutCard size="small">
            <Space direction="vertical" style={{ width: '100%' }}>
              {items.map((shortcut) => (
                <ShortcutRow key={shortcut.id}>
                  <ShortcutInfo>
                    <Space size={4}>
                      <ShortcutName>{shortcut.name}</ShortcutName>
                      <Tooltip title={shortcut.description}>
                        <QuestionCircleOutlined style={{ fontSize: 12, color: Color.TextSecondary, cursor: 'help' }} />
                      </Tooltip>
                    </Space>
                    <ShortcutDesc>{shortcut.description}</ShortcutDesc>
                  </ShortcutInfo>
                  <Space size={8}>
                    {editingId === shortcut.id ? (
                      <ShortcutInput
                        size="small"
                        value={editingKeys}
                        onKeyDown={(e) => handleKeyDown(e, shortcut.id)}
                        onBlur={() => setEditingId(null)}
                        autoFocus
                        readOnly
                      />
                    ) : (
                      <Tag
                        style={{ cursor: 'pointer', fontSize: FontSize.Small, fontFamily: "'SF Mono', 'Fira Code', monospace" }}
                        onClick={() => handleStartEdit(shortcut.id, shortcut.keys)}
                      >
                        {shortcut.keys}
                      </Tag>
                    )}
                    <Switch
                      checked={shortcut.enabled}
                      onChange={(checked) => handleToggle(shortcut.id, checked)}
                      size="small"
                    />
                  </Space>
                </ShortcutRow>
              ))}
            </Space>
          </ShortcutCard>
        </React.Fragment>
      ))}
    </Wrapper>
  );
};