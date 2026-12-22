/**
 * Reverse Engineering 会话的消息流区域。
 */
import type { ReactElement } from 'react';
import type { RefObject } from 'react';
import type { ReMessage } from '../../../../../../../../shared/localLlm/re';
import { Messages, MessageColumn, Bubble, ToolBox, Empty } from './reWorkspaceStyled';

// 消息流属性
interface ReMessagesProps {
  messages: ReMessage[];
  bottomRef: RefObject<HTMLDivElement | null>;
}

// 会话消息流
export function ReMessages(props: ReMessagesProps): ReactElement {
  return (
    <Messages aria-label="Reverse engineering 对话">
      <MessageColumn>
        {props.messages.length === 0 ? (
          <Empty>
            描述要分析的二进制或程序，模型会通过 REA MCP 工具（rea__*）获取证据并解释。没有 REA
            工具时，请把需要的证据粘贴进来。
          </Empty>
        ) : (
          props.messages.map((message, index) =>
            message.role === 'tool' ? (
              <ToolBox key={`tool-${index}`}>
                {message.name ? `工具 ${message.name}：` : ''}
                {message.content.slice(0, 2000)}
              </ToolBox>
            ) : (
              <Bubble key={`${message.role}-${index}`} $role={message.role}>
                {message.content ||
                  (message.toolCalls
                    ? `调用工具：${message.toolCalls.map((c) => c.name).join('、')}`
                    : '')}
              </Bubble>
            ),
          )
        )}
        <div ref={props.bottomRef} />
      </MessageColumn>
    </Messages>
  );
}
