/**
 * Stencil 标注状态与合并测试：合法流转、非法流转、集合合并与有界历史。
 */

import {
  boundStencilAnnotationHistory,
  changeStencilAnnotationStatus,
  clampAnnotationHistoryLimit,
  createStencilAnnotation,
  createStencilAnnotationState,
  mergeStencilAnnotationStates,
  StencilAnnotationError,
} from '../stencilAnnotationCore';
import type {
  CreateStencilAnnotationInput,
  StencilAnnotationState,
} from '../stencilAnnotationTypes';

/** 创建默认输入 */
function createInput(id: string, note?: string): CreateStencilAnnotationInput {
  return {
    id,
    target: { kind: 'selector', value: '#root' },
    note: note ?? `说明 ${id}`,
    author: 'alice',
    createdAt: 100,
  };
}

/** 捕获标注错误码 */
function captureError(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof StencilAnnotationError ? error.code : 'unknown';
  }
  return 'none';
}

/** 创建单条标注状态 */
function createOne(): StencilAnnotationState {
  return createStencilAnnotation(createStencilAnnotationState(), createInput('ann-1'));
}

describe('stencilAnnotationCore 状态流转', () => {
  it('open 可流转到 resolved 并记录前后状态', () => {
    const state = changeStencilAnnotationStatus(createOne(), { id: 'ann-1', status: 'resolved', at: 200 });
    expect(state.annotations[0].status).toBe('resolved');
    expect(state.history[1]).toMatchObject({ action: 'status', fromStatus: 'open', toStatus: 'resolved' });
  });

  it('resolved 可直接重新打开', () => {
    const resolved = changeStencilAnnotationStatus(createOne(), {
      id: 'ann-1',
      status: 'resolved',
      at: 200,
    });
    const reopened = changeStencilAnnotationStatus(resolved, { id: 'ann-1', status: 'open', at: 300 });
    expect(reopened.annotations[0].status).toBe('open');
  });

  it('resolved 不能直接变更为 dismissed', () => {
    const resolved = changeStencilAnnotationStatus(createOne(), {
      id: 'ann-1',
      status: 'resolved',
      at: 200,
    });
    const code = captureError(() =>
      changeStencilAnnotationStatus(resolved, { id: 'ann-1', status: 'dismissed', at: 300 }),
    );
    expect(code).toBe('invalid-transition');
  });

  it('相同状态不追加历史', () => {
    const state = createOne();
    expect(changeStencilAnnotationStatus(state, { id: 'ann-1', status: 'open', at: 200 })).toBe(state);
  });

  it('未知标识抛出未找到', () => {
    const code = captureError(() =>
      changeStencilAnnotationStatus(createStencilAnnotationState(), { id: 'x', status: 'open', at: 1 }),
    );
    expect(code).toBe('not-found');
  });
});

describe('stencilAnnotationCore 合并', () => {
  it('按标识与内容去重并记录合并历史', () => {
    const base = createStencilAnnotation(
      createStencilAnnotationState(),
      createInput('ann-1', '共享说明'),
    );
    const incoming = createStencilAnnotation(
      createStencilAnnotation(
        createStencilAnnotationState(),
        createInput('ann-1-dup', '共享说明'),
      ),
      createInput('ann-2', '新增说明'),
    );
    const merged = mergeStencilAnnotationStates(base, incoming, 500);
    expect(merged.annotations.map((item) => item.id)).toEqual(['ann-1', 'ann-2']);
    expect(merged.history.filter((entry) => entry.action === 'merge')).toHaveLength(1);
    expect(merged.history[merged.history.length - 1]).toMatchObject({
      annotationId: 'ann-2',
      at: 500,
      toStatus: 'open',
    });
  });

  it('相同标识不会覆盖已有标注', () => {
    const base = createOne();
    const incoming = createStencilAnnotation(createStencilAnnotationState(), createInput('ann-1', '另一条'));
    const merged = mergeStencilAnnotationStates(base, incoming, 500);
    expect(merged.annotations).toHaveLength(1);
    expect(merged.annotations[0].note).toBe('说明 ann-1');
  });

  it('合并不修改原始状态', () => {
    const base = createOne();
    const incoming = createStencilAnnotation(createStencilAnnotationState(), createInput('ann-2'));
    mergeStencilAnnotationStates(base, incoming, 500);
    expect(base.annotations).toHaveLength(1);
    expect(base.history).toHaveLength(1);
  });

  it('非法合并时间被拒绝', () => {
    const code = captureError(() =>
      mergeStencilAnnotationStates(createOne(), createStencilAnnotationState(), -1),
    );
    expect(code).toBe('invalid-annotation');
  });

  it('来源状态结构非法时拒绝合并', () => {
    const invalidIncoming = {
      annotations: [],
      history: [{ sequence: 0, action: 'create', annotationId: 'x', at: 1, fromStatus: null, toStatus: null }],
    } as unknown as StencilAnnotationState;
    const code = captureError(() => mergeStencilAnnotationStates(createOne(), invalidIncoming, 1));
    expect(code).toBe('invalid-state');
  });
});

describe('stencilAnnotationCore 有界历史', () => {
  it('创建时按上限保留最新历史', () => {
    let state = createStencilAnnotationState();
    for (let index = 0; index < 5; index += 1) {
      state = createStencilAnnotation(state, createInput(`ann-${index}`), 3);
    }
    expect(state.history).toHaveLength(3);
    expect(state.history.map((entry) => entry.sequence)).toEqual([3, 4, 5]);
    expect(state.annotations).toHaveLength(5);
  });

  it('历史裁剪返回原状态之外的新容器', () => {
    const created = createOne();
    const bounded = boundStencilAnnotationHistory(created, 1);
    expect(bounded.history).toHaveLength(1);
    expect(bounded.annotations).toBe(created.annotations);
  });

  it('历史上限收敛到硬边界', () => {
    expect(clampAnnotationHistoryLimit(0)).toBe(1);
    expect(clampAnnotationHistoryLimit(1.9)).toBe(1);
    expect(clampAnnotationHistoryLimit(9999)).toBe(500);
    expect(clampAnnotationHistoryLimit(Number.NaN)).toBe(100);
  });
});
