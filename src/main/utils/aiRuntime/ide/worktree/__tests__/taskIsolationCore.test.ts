/**
 * 子任务隔离选择核心单测
 *
 * 覆盖：未设置零漂移、显式开启/关闭、能力关闭时的可读拒绝、
 * 非法类型拒绝与批量继承规则。
 */

import {
  judgeTaskIsolationRequest,
  normalizeTaskIsolationSelection,
  resolveTaskBatchIsolationValue,
} from '../taskIsolationCore';

describe('normalizeTaskIsolationSelection', () => {
  it('未设置：undefined/null 归一为跟随全局', () => {
    expect(normalizeTaskIsolationSelection(undefined)).toEqual({ kind: 'inherit' });
    expect(normalizeTaskIsolationSelection(null)).toEqual({ kind: 'inherit' });
  });

  it('布尔值：true/false 分别归一为开启/关闭', () => {
    expect(normalizeTaskIsolationSelection(true)).toEqual({ kind: 'enabled' });
    expect(normalizeTaskIsolationSelection(false)).toEqual({ kind: 'disabled' });
  });

  it('非布尔值视为非法', () => {
    expect(normalizeTaskIsolationSelection('true').kind).toBe('invalid');
    expect(normalizeTaskIsolationSelection(1).kind).toBe('invalid');
  });
});

describe('judgeTaskIsolationRequest', () => {
  it('未设置时完全跟随全局能力（零漂移）', () => {
    expect(judgeTaskIsolationRequest({ value: undefined, capabilityEnabled: false })).toEqual({
      ok: true,
      isolate: false,
      explicit: false,
    });
    expect(judgeTaskIsolationRequest({ value: undefined, capabilityEnabled: true })).toEqual({
      ok: true,
      isolate: true,
      explicit: false,
    });
  });

  it('能力关闭时显式 true：派发前拒绝并给出可读原因', () => {
    const verdict = judgeTaskIsolationRequest({ value: true, capabilityEnabled: false });
    expect(verdict.ok).toBe(false);
    expect(verdict.isolate).toBe(false);
    expect(verdict.message).toContain('未启用子任务隔离能力');
  });

  it('能力开启时显式 true：走隔离', () => {
    expect(judgeTaskIsolationRequest({ value: true, capabilityEnabled: true })).toEqual({
      ok: true,
      isolate: true,
      explicit: true,
    });
  });

  it('显式 false：即使全局开启也退出隔离', () => {
    expect(judgeTaskIsolationRequest({ value: false, capabilityEnabled: true })).toEqual({
      ok: true,
      isolate: false,
      explicit: true,
    });
    expect(judgeTaskIsolationRequest({ value: false, capabilityEnabled: false })).toEqual({
      ok: true,
      isolate: false,
      explicit: true,
    });
  });

  it('非法类型：拒绝并提示只接受布尔值', () => {
    const verdict = judgeTaskIsolationRequest({ value: 'yes', capabilityEnabled: true });
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toContain('只接受布尔值');
  });
});

describe('resolveTaskBatchIsolationValue', () => {
  it('子任务项显式布尔值优先', () => {
    expect(resolveTaskBatchIsolationValue({ itemValue: false, rootValue: true })).toBe(false);
    expect(resolveTaskBatchIsolationValue({ itemValue: true, rootValue: false })).toBe(true);
  });

  it('子任务项未设置时继承调用级默认值', () => {
    expect(resolveTaskBatchIsolationValue({ itemValue: undefined, rootValue: true })).toBe(true);
    expect(resolveTaskBatchIsolationValue({ itemValue: null, rootValue: false })).toBe(false);
  });

  it('两侧都未设置时返回 undefined（跟随全局）', () => {
    expect(resolveTaskBatchIsolationValue({ itemValue: undefined, rootValue: undefined })).toBeUndefined();
  });
});
