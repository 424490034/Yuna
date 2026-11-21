/**
 * Stencil 标注核心测试：创建归一化、查询、更新、删除、去重与字段校验。
 */

import {
  createStencilAnnotation,
  createStencilAnnotationState,
  getStencilAnnotation,
  removeStencilAnnotation,
  StencilAnnotationError,
  updateStencilAnnotation,
} from '../stencilAnnotationCore';
import type { CreateStencilAnnotationInput, StencilAnnotationTarget } from '../stencilAnnotationTypes';

/** 创建默认输入 */
function createInput(overrides?: Partial<CreateStencilAnnotationInput>): CreateStencilAnnotationInput {
  return {
    id: 'ann-1',
    target: { kind: 'selector', value: '#root' },
    note: '需要调整间距',
    author: 'alice',
    createdAt: 100,
    ...overrides,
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

describe('stencilAnnotationCore 创建与查询', () => {
  it('创建时归一化字段并写入创建历史', () => {
    const state = createStencilAnnotation(
      createStencilAnnotationState(),
      createInput({
        id: ' ann-1 ',
        target: { kind: 'node', value: '  panel-a ' },
        note: '  需要调整间距  ',
        author: ' alice ',
      }),
    );
    expect(state.annotations).toEqual([
      {
        id: 'ann-1',
        target: { kind: 'node', value: 'panel-a' },
        note: '需要调整间距',
        status: 'open',
        createdAt: 100,
        author: 'alice',
      },
    ]);
    expect(state.history).toHaveLength(1);
    expect(state.history[0]).toMatchObject({
      sequence: 1,
      action: 'create',
      annotationId: 'ann-1',
      fromStatus: null,
      toStatus: 'open',
    });
  });

  it('支持指定初始状态并通过标识查询', () => {
    const state = createStencilAnnotation(
      createStencilAnnotationState(),
      createInput({ status: 'resolved' }),
    );
    expect(getStencilAnnotation(state, 'ann-1')?.status).toBe('resolved');
    expect(getStencilAnnotation(state, 'missing')).toBeNull();
  });

  it('相同目标、内容与创建者重复创建时返回原状态', () => {
    const first = createStencilAnnotation(createStencilAnnotationState(), createInput());
    const second = createStencilAnnotation(first, createInput({ id: 'ann-2' }));
    expect(second).toBe(first);
    expect(second.annotations).toHaveLength(1);
    expect(second.history).toHaveLength(1);
  });

  it('相同标识但内容不同时抛出重复标识错误', () => {
    const first = createStencilAnnotation(createStencilAnnotationState(), createInput());
    const code = captureError(() => createStencilAnnotation(first, createInput({ note: '另一条' })));
    expect(code).toBe('duplicate-id');
  });

  it('创建不修改传入状态', () => {
    const original = createStencilAnnotationState();
    const next = createStencilAnnotation(original, createInput());
    expect(original.annotations).toHaveLength(0);
    expect(original.history).toHaveLength(0);
    expect(next).not.toBe(original);
  });
});

describe('stencilAnnotationCore 更新与删除', () => {
  it('更新内容、创建者与目标并记录历史', () => {
    const created = createStencilAnnotation(createStencilAnnotationState(), createInput());
    const updated = updateStencilAnnotation(created, {
      id: 'ann-1',
      note: '新的说明',
      author: 'bob',
      target: { kind: 'selector', value: '.panel' },
      at: 200,
    });
    expect(updated.annotations[0]).toMatchObject({
      note: '新的说明',
      author: 'bob',
      target: { kind: 'selector', value: '.panel' },
    });
    expect(updated.history[1]).toMatchObject({ action: 'update', at: 200 });
  });

  it('无字段变化时不追加历史', () => {
    const created = createStencilAnnotation(createStencilAnnotationState(), createInput());
    const updated = updateStencilAnnotation(created, { id: 'ann-1', note: '需要调整间距', at: 200 });
    expect(updated).toBe(created);
    expect(updated.history).toHaveLength(1);
  });

  it('更新不存在的标注时抛出未找到', () => {
    const code = captureError(() =>
      updateStencilAnnotation(createStencilAnnotationState(), { id: 'missing', note: 'x', at: 1 }),
    );
    expect(code).toBe('not-found');
  });

  it('删除标注并记录删除历史', () => {
    const created = createStencilAnnotation(createStencilAnnotationState(), createInput());
    const removed = removeStencilAnnotation(created, { id: 'ann-1', at: 300 });
    expect(removed.annotations).toHaveLength(0);
    expect(removed.history[1]).toMatchObject({ action: 'delete', fromStatus: 'open', toStatus: null });
  });

  it('删除不存在的标注时抛出未找到', () => {
    const code = captureError(() => removeStencilAnnotation(createStencilAnnotationState(), { id: 'x', at: 1 }));
    expect(code).toBe('not-found');
  });
});

describe('stencilAnnotationCore 字段校验', () => {
  const cases: Array<{ name: string; input: CreateStencilAnnotationInput }> = [
    { name: '空标识', input: createInput({ id: ' ' }) },
    { name: '非法标识', input: createInput({ id: 'bad id' }) },
    { name: '空内容', input: createInput({ note: ' ' }) },
    { name: '空创建者', input: createInput({ author: '' }) },
    { name: '负数创建时间', input: createInput({ createdAt: -1 }) },
    { name: '小数创建时间', input: createInput({ createdAt: 1.5 }) },
    { name: '内容含控制字符', input: createInput({ note: '坏\u0000字符' }) },
    { name: '创建者含换行', input: createInput({ author: 'a\nb' }) },
    {
      name: '非法目标类型',
      input: createInput({ target: { kind: 'bad', value: 'x' } as unknown as StencilAnnotationTarget }),
    },
    { name: '空目标', input: createInput({ target: { kind: 'selector', value: '  ' } }) },
  ];

  it.each(cases)('$name 被拒绝', ({ input }) => {
    expect(captureError(() => createStencilAnnotation(createStencilAnnotationState(), input))).toBe(
      'invalid-annotation',
    );
  });

  it('超过内容长度上限被拒绝', () => {
    const input = createInput({ note: 'a'.repeat(8193) });
    expect(captureError(() => createStencilAnnotation(createStencilAnnotationState(), input))).toBe(
      'invalid-annotation',
    );
  });

  it('多行内容允许换行与制表符', () => {
    const state = createStencilAnnotation(
      createStencilAnnotationState(),
      createInput({ note: '第一行\n\t第二行' }),
    );
    expect(state.annotations[0].note).toBe('第一行\n\t第二行');
  });
});
