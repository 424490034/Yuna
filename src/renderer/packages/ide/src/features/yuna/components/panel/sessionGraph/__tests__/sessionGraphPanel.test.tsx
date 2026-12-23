/**
 * 会话分支树浮层交互测试：子项展开、按项回退、并排比较与概览定位。
 */
import { fireEvent, render } from '@testing-library/react';
import type { TFunction } from '../../../../../../../../agent-chat/src/i18n';
import type { SessionGraphNode, SessionGraphPayload } from '../../../../../../../../agent-chat/src/types/sessionGraphTypes';
import { layoutSessionGraph } from '../../../../../../../../agent-chat/src/utils/sessionGraphLayout';
import { SessionGraphPanel } from '../../../../../../../../agent-chat/src/components/panel/sessionGraph/SessionGraphPanel';

/** 翻译函数桩（直接返回 key） */
const t: TFunction = (key) => key;

/** 断言元素存在并返回 */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('element not found');
  }
  return value;
}

/** 构造节点 */
function node(partial: Partial<SessionGraphNode> & Pick<SessionGraphNode, 'id' | 'parentId'>): SessionGraphNode {
  return {
    kind: 'message',
    role: 'assistant',
    text: partial.id,
    branchCount: 1,
    timestamp: 1,
    ...partial,
  };
}

/** 构造测试布局 */
function buildLayout() {
  const payload: SessionGraphPayload = {
    currentLeafId: 'b2',
    nodes: [
      node({ id: 'u1', parentId: null, role: 'user' }),
      node({
        id: 'a1',
        parentId: 'u1',
        blocks: [
          { kind: 'thinking', text: '思考' },
          { kind: 'text', text: '正文' },
          { kind: 'tool', text: 'read_file' },
        ],
      }),
      node({ id: 'b1', parentId: 'u1', text: '侧分支' }),
      node({ id: 'b2', parentId: 'u1', text: '当前分支' }),
    ],
  };
  return layoutSessionGraph(payload, new Map([['u1', 0], ['a1', 1], ['b2', 2]]));
}

describe('SessionGraphPanel 交互', () => {
  it('展开 assistant 行显示子项，点击子项回退到所属消息', () => {
    const onConfirm = jest.fn();
    const { container } = render(
      <SessionGraphPanel layout={buildLayout()} t={t} onConfirm={onConfirm} onCancel={jest.fn()} />
    );
    const row = must(container.querySelector('[data-node-id="a1"]'));
    const actions = row.querySelectorAll('.ref-session-graph-row__icon');
    fireEvent.click(must(actions.item(0)));
    expect(row.querySelectorAll('.ref-session-graph-item')).toHaveLength(3);
    fireEvent.click(must(row.querySelector('.ref-session-graph-item__rewind')));
    expect(onConfirm).toHaveBeenCalledWith(1, 'a1');
  });

  it('标记基准并比较另一行时展示并排比较列', () => {
    const { container } = render(
      <SessionGraphPanel layout={buildLayout()} t={t} onConfirm={jest.fn()} onCancel={jest.fn()} />
    );
    const anchorRow = must(container.querySelector('[data-node-id="a1"]'));
    const anchorActions = anchorRow.querySelectorAll('.ref-session-graph-row__icon');
    fireEvent.click(must(anchorActions.item(anchorActions.length - 1)));
    const openButton = must(container.querySelector('.ref-session-graph-compare-open')) as HTMLButtonElement;
    expect(openButton.disabled).toBe(false);
    fireEvent.click(openButton);
    expect(container.querySelector('.ref-session-graph-compare')).not.toBeNull();
    const columns = container.querySelectorAll('.ref-session-graph-compare__col');
    expect(columns).toHaveLength(2);
    expect(columns[0]?.querySelectorAll('.ref-session-graph-compare__entry')).toHaveLength(1);
    expect(columns[1]?.querySelectorAll('.ref-session-graph-compare__entry')).toHaveLength(1);
  });

  it('点击概览标记定位到对应行', () => {
    const { container } = render(
      <SessionGraphPanel layout={buildLayout()} t={t} onConfirm={jest.fn()} onCancel={jest.fn()} />
    );
    const markers = container.querySelectorAll('.ref-session-graph-overview__marker');
    expect(markers.length).toBeGreaterThan(0);
    fireEvent.click(must(markers.item(0)));
    expect(must(markers.item(0)).className).toContain('is-active');
  });
});
