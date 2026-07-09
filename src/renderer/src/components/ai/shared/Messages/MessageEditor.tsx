/**
 * MessageEditor — 消息内联编辑组件。
 *
 * 对齐 cherry-studio MessageEditor，提供 TextArea 编辑 + 取消/保存/保存并重发。
 * 仅对 user 角色消息开放编辑。
 */

import { useState, useCallback } from 'react';
import { Input, Button } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import type { YuanUIMessage } from '../types/message';

// info MessageEditor Props
export interface MessageEditorProps {
  // info 待编辑的消息
  message: YuanUIMessage;
  // info 保存回调（仅更新内容不重发）
  onSave: (messageId: string, newContent: string) => Promise<void>;
  // info 保存并重新发送回调
  onResend: (messageId: string, newContent: string) => Promise<void>;
  // info 取消回调
  onCancel: () => void;
}

// info 编辑器容器
const EditorContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 1px solid ${Color.Primary};
  border-radius: 8px;
  background-color: ${Color.BackgroundSecondary};
`;

// info 按钮行
const ButtonRow = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
`;

// info TextArea 样式
const StyledTextArea = styled(Input.TextArea)`
  font-size: ${FontSize.Medium};
  resize: vertical;
  min-height: 60px;
`;

/**
 * MessageEditor — 消息内联编辑组件
 */
export function MessageEditor({ message, onSave, onResend, onCancel }: MessageEditorProps): JSX.Element {
  // info 编辑文本状态，初始值 = 消息 content
  const [value, setValue] = useState(message.content);

  // info 文本变化处理
  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setValue(e.target.value);
  }, []);

  // info 保存（仅更新不重发）
  const handleSave = useCallback(async () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    await onSave(message.id, trimmed);
  }, [value, message.id, onSave]);

  // info 保存并重新发送
  const handleResend = useCallback(async () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    await onResend(message.id, trimmed);
  }, [value, message.id, onResend]);

  // info 键盘事件：Escape 取消
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    },
    [onCancel],
  );

  return (
    <EditorContainer>
      <StyledTextArea
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        autoFocus
        autoSize={{ minRows: 2, maxRows: 10 }}
        placeholder="编辑消息内容…"
      />
      <ButtonRow>
        <Button size="small" onClick={onCancel}>
          取消
        </Button>
        <Button size="small" onClick={handleSave} disabled={!value.trim()}>
          保存
        </Button>
        <Button size="small" type="primary" onClick={handleResend} disabled={!value.trim()}>
          保存并重新发送
        </Button>
      </ButtonRow>
    </EditorContainer>
  );
}