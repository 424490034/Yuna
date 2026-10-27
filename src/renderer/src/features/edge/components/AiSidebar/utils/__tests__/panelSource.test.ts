// info panelSource 单测：历史字段投影与历史/实时字段级合并
import type { YuanMessagePart } from '../../../../../../components/ai/shared/types/parts';
import type { YunaPanelChatMessage } from '../../../../../ai/yunaPanel/types';
import {
  mergePanelMessages,
  projectHistoryMessages,
  type ProjectableHistoryMessage,
} from '../panelSource';

// info 历史思考 part
const REASONING_PART: YuanMessagePart = { type: 'reasoning', text: '先想一下' };
// info 历史工具调用 part
const TOOL_CALL_PART: YuanMessagePart = {
  type: 'data-tool-call',
  data: { toolCallId: 't1', toolName: 'Bash', args: { command: 'ls' } },
};
// info 历史工具结果 part
const TOOL_RESULT_PART: YuanMessagePart = {
  type: 'data-tool-result',
  data: { toolCallId: 't1', toolName: 'Bash', result: 'ok' },
};
// info 历史用户附件 part
const FILE_PART: YuanMessagePart = {
  type: 'file',
  mediaType: 'image/png',
  url: '/tmp/a.png',
  filename: 'a.png',
};

describe('projectHistoryMessages', () => {
  it('投影 reasoning/tool/file/metadata 字段', () => {
    // info 历史消息（含思考、工具、附件、Token 元数据）
    const history: ProjectableHistoryMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: '看图',
        parts: [FILE_PART],
        metadata: { promptTokens: 7, completionTokens: 0, totalTokens: 7 },
      },
      {
        id: 'a1',
        role: 'assistant',
        content: '答案',
        parts: [REASONING_PART, TOOL_CALL_PART, TOOL_RESULT_PART],
        metadata: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      },
    ];

    const projected = projectHistoryMessages(history);

    expect(projected).toHaveLength(2);
    expect(projected[0]?.files).toEqual([{ name: 'a.png', path: '/tmp/a.png' }]);
    expect(projected[0]?.tokenUsage).toEqual({
      inputTokens: 7,
      outputTokens: 0,
      totalTokens: 7,
    });
    expect(projected[1]?.thinking).toBe('先想一下');
    expect(projected[1]?.toolParts).toEqual([TOOL_CALL_PART, TOOL_RESULT_PART]);
    expect(projected[1]?.tokenUsage).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    });
  });
});

describe('mergePanelMessages', () => {
  it('同 id 时 live 只覆盖 content，历史 thinking/usage/files 保留', () => {
    // info 历史消息（带完整字段）
    const history: YunaPanelChatMessage = {
      id: 'a1',
      role: 'assistant',
      content: '历史正文',
      thinking: '历史思考',
      files: [{ name: 'h.txt' }],
      tokenUsage: { inputTokens: 1 },
      toolParts: [TOOL_CALL_PART],
    };
    // info 实时消息（仅正文）
    const live: YunaPanelChatMessage = {
      id: 'a1',
      role: 'assistant',
      content: '实时正文',
    };

    const [merged] = mergePanelMessages([history], [live]);

    expect(merged).toMatchObject({
      id: 'a1',
      content: '实时正文',
      thinking: '历史思考',
      files: [{ name: 'h.txt' }],
      tokenUsage: { inputTokens: 1 },
    });
    expect(merged?.toolParts).toEqual([TOOL_CALL_PART]);
  });

  it('live toolParts 为空数组时不覆盖历史工具', () => {
    // info 历史消息工具
    const history: YunaPanelChatMessage = {
      id: 'a1',
      role: 'assistant',
      content: '历史',
      toolParts: [TOOL_CALL_PART],
    };
    // info 实时消息空工具数组
    const live: YunaPanelChatMessage = {
      id: 'a1',
      role: 'assistant',
      content: '实时',
      toolParts: [],
    };

    const [merged] = mergePanelMessages([history], [live]);

    expect(merged?.toolParts).toEqual([TOOL_CALL_PART]);
  });

  it('live 携带工具过程时覆盖历史工具字段', () => {
    // info 历史消息工具
    const history: YunaPanelChatMessage = {
      id: 'a1',
      role: 'assistant',
      content: '历史',
      toolParts: [TOOL_CALL_PART],
    };
    // info 实时消息工具
    const live: YunaPanelChatMessage = {
      id: 'a1',
      role: 'assistant',
      content: '实时',
      toolParts: [TOOL_RESULT_PART],
    };

    const [merged] = mergePanelMessages([history], [live]);

    expect(merged?.toolParts).toEqual([TOOL_RESULT_PART]);
  });
});
