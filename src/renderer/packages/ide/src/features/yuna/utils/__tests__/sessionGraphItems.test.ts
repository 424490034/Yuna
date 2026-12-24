/**
 * 会话分支子项派生测试：思考/正文/工具调用与可回退标记。
 */
import type { SessionGraphPayload } from '../../../../../../agent-chat/src/types/sessionGraphTypes';
import { layoutSessionGraph } from '../../../../../../agent-chat/src/utils/sessionGraphLayout';
import { buildRowItems } from '../../../../../../agent-chat/src/utils/sessionGraphItems';

/** 构造布局并取指定行 */
function rowOf(payload: SessionGraphPayload, id: string) {
  const row = layoutSessionGraph(payload).rows.find((item) => item.id === id);
  if (!row) {
    throw new Error(`row ${id} not found`);
  }
  return row;
}

describe('buildRowItems', () => {
  it('按序输出思考、正文与工具子项，工具标记可回退', () => {
    const row = rowOf(
      {
        currentLeafId: 'a1',
        nodes: [
          {
            id: 'a1',
            parentId: null,
            kind: 'message',
            role: 'assistant',
            text: '回复',
            branchCount: 1,
            timestamp: 1,
            blocks: [
              { kind: 'thinking', text: '思考' },
              { kind: 'text', text: '正文' },
              { kind: 'tool', text: 'read_file' },
            ],
          },
        ],
      },
      'a1'
    );
    const items = buildRowItems(row);
    expect(items.map((item) => item.kind)).toEqual(['thinking', 'text', 'tool']);
    expect(items.map((item) => item.key)).toEqual(['a1:0', 'a1:1', 'a1:2']);
    expect(items.every((item) => item.rewindable)).toBe(true);
  });

  it('无内容块返回空数组', () => {
    const row = rowOf(
      {
        currentLeafId: 'u1',
        nodes: [
          {
            id: 'u1',
            parentId: null,
            kind: 'message',
            role: 'user',
            text: '你好',
            branchCount: 1,
            timestamp: 1,
          },
        ],
      },
      'u1'
    );
    expect(buildRowItems(row)).toEqual([]);
  });
});
