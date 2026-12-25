/**
 * 角色访谈窗口：选一个设定集条目，以角色身份与作者对话（探索语气、经历与想法）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select } from 'antd';
import styled from 'styled-components';
import type { WritingBibleEntry } from '../../../../../../../../shared/localLlm/writing';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 消息
interface InterviewMessage {
  role: 'user' | 'assistant';
  content: string;
}

// 选择器行
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
`;

// 消息区
const Messages = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow-y: auto;
  padding: 8px 0;
`;

// 消息气泡
const Bubble = styled.div<{ $role: string }>`
  max-width: 90%;
  padding: 8px 12px;
  border-radius: var(--void-radius-sm);
  border: 1px solid ${theme.borderSoft};
  background: ${(p) => (p.$role === 'user' ? theme.selected : theme.panel)};
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  align-self: ${(p) => (p.$role === 'user' ? 'flex-end' : 'flex-start')};
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 固定宽度的选择器容器
const SelectWidth = styled.div`
  width: 240px;
`;

// 角色访谈窗口属性
interface WritingInterviewDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  bible: WritingBibleEntry[];
}

// 角色访谈窗口
export function WritingInterviewDialog(props: WritingInterviewDialogProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 选中的条目
  const [entryId, setEntryId] = useState('');
  // 消息
  const [messages, setMessages] = useState<InterviewMessage[]>([]);
  // 输入
  const [input, setInput] = useState('');
  // 发送中
  const [sending, setSending] = useState(false);
  // 底部锚点
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // 打开时初始化选中条目
  useEffect(() => {
    if (!props.open) return;
    setEntryId(props.bible[0]?.id ?? '');
    setMessages([]);
    setInput('');
  }, [props.open, props.bible]);

  // 滚动到底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, sending]);

  // 发送消息
  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending || !entryId) return;
    const next: InterviewMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setSending(true);
    try {
      const reply = await localLlmApi.writingInterview(props.projectId, entryId, next);
      setMessages([...next, { role: 'assistant', content: reply }]);
    } catch {
      setMessages(next);
    } finally {
      setSending(false);
    }
  }, [entryId, input, messages, props.projectId, sending]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.角色访谈')}
      footer={null}
      width={720}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Row>
        <Hint>{t('llm.访谈对象')}</Hint>
        <SelectWidth>
          <Select
            value={entryId || undefined}
            placeholder={t('llm.选择一个设定条目')}
            options={props.bible.map((entry) => ({ value: entry.id, label: entry.name }))}
            onChange={(value: string) => {
              setEntryId(value);
              setMessages([]);
            }}
          />
        </SelectWidth>
      </Row>
      {props.bible.length === 0 ? (
        <Hint>{t('llm.还没有设定条目。先在“设定集”中创建角色。')}</Hint>
      ) : (
        <>
          <Messages aria-label={t('llm.角色访谈对话')}>
            {messages.map((message, index) => (
              <Bubble key={`${message.role}-${index}`} $role={message.role}>
                {message.content}
              </Bubble>
            ))}
            {sending ? <Hint>…</Hint> : null}
            <div ref={bottomRef} />
          </Messages>
          <Row>
            <Input.TextArea
              rows={2}
              value={input}
              placeholder={t('llm.问这个角色一些问题（例如：你对灯塔那晚发生了什么怎么看？）')}
              disabled={sending}
              onChange={(event) => setInput(event.target.value)}
            />
            <Button type="primary" loading={sending} disabled={sending || !input.trim()} onClick={() => void send()}>
              {t('llm.发送')}
            </Button>
          </Row>
        </>
      )}
    </Modal>
  );
}
