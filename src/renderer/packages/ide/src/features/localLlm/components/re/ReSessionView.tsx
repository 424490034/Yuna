/**
 * Reverse Engineering 会话视图：头部、消息流与输入区。
 */
import type { RefObject } from 'react';
import type { ReactElement } from 'react';
import { Button, Input } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import type { ReSession } from '../../../../../../../../shared/localLlm/re';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { ReMessages } from './ReMessages';
import { ReSessionHeader } from './ReSessionHeader';
import { Wrap, Composer, ComposerColumn, ErrorText, ChatCardFrame } from './reWorkspaceStyled';

// 会话视图属性
interface ReSessionViewProps {
  session: ReSession;
  toolCount: number | null;
  error: string | null;
  input: string;
  sending: boolean;
  targetText: string;
  goalText: string;
  bottomRef: RefObject<HTMLDivElement | null>;
  onBack: () => void;
  onTarget: (value: string) => void;
  onTargetCommit: () => void;
  onGoal: (value: string) => void;
  onGoalCommit: () => void;
  onOutcome: (value: ReSession['outcome']) => void;
  onInput: (value: string) => void;
  onSend: () => void;
}

// 会话视图
export function ReSessionView(props: ReSessionViewProps): ReactElement {
  // 本地模型窗口翻译函数
  const t = useLocalLlmT();
  return (
    <Wrap>
      <ReSessionHeader
        title={props.session.title}
        toolCount={props.toolCount}
        targetText={props.targetText}
        goalText={props.goalText}
        outcome={props.session.outcome}
        onBack={props.onBack}
        onTarget={props.onTarget}
        onTargetCommit={props.onTargetCommit}
        onGoal={props.onGoal}
        onGoalCommit={props.onGoalCommit}
        onOutcome={props.onOutcome}
      />
      <ChatCardFrame>
        <ReMessages messages={props.session.messages} bottomRef={props.bottomRef} />
      </ChatCardFrame>
      {props.error ? <ErrorText>{props.error}</ErrorText> : null}
      <Composer>
        <ComposerColumn>
          <Input.TextArea
            rows={3}
            value={props.input}
            placeholder={t('llm.输入问题或要分析的目标…（Ctrl+Enter 发送）')}
            disabled={props.sending}
            onChange={(event) => props.onInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                props.onSend();
              }
            }}
          />
          <Button
            type="primary"
            icon={<SendOutlined />}
            loading={props.sending}
            disabled={props.sending || !props.input.trim()}
            onClick={props.onSend}
          >
            {t('llm.发送')}
          </Button>
        </ComposerColumn>
      </Composer>
    </Wrap>
  );
}
