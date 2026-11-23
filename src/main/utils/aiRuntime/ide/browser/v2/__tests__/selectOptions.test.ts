/**
 * @jest-environment node
 */
// info Browser Relay v2 下拉选项测试：入参归一化、匹配优先级、单选与多选结果

import {
  normalizeSelectOptions,
  planSelectOptions,
  type SelectOptionDescriptor,
} from '../selectOptions';

/** 构造下拉选项描述 */
function option(
  index: number,
  label: string,
  value: string,
  disabled = false,
): SelectOptionDescriptor {
  return { index, label, value, disabled };
}

describe('Browser Relay v2 下拉选项', () => {
  it('字符串入参归一化为 string 类型', () => {
    expect(normalizeSelectOptions(['北京', '上海'])).toEqual([
      { kind: 'string', value: '北京' },
      { kind: 'string', value: '上海' },
    ]);
  });

  it('对象入参只接受单一 label、value 或 index', () => {
    expect(normalizeSelectOptions([{ label: '甲' }, { value: 'a' }, { index: 2 }])).toEqual([
      { kind: 'label', value: '甲' },
      { kind: 'value', value: 'a' },
      { kind: 'index', value: 2 },
    ]);
    expect(() => normalizeSelectOptions([{ label: '甲', value: 'a' }])).toThrow(/select\(\)/);
    expect(() => normalizeSelectOptions([{ index: -1 }])).toThrow(/select\(\)/);
    expect(() => normalizeSelectOptions([{ index: 1.5 }])).toThrow(/select\(\)/);
    expect(() => normalizeSelectOptions([{ foo: 'x' }])).toThrow(/select\(\)/);
  });

  it('字符串优先匹配 value，其次匹配 label', () => {
    const options = [option(0, '北京', 'beijing'), option(1, '上海', 'shanghai')];
    expect(planSelectOptions(normalizeSelectOptions(['shanghai']), options, false).indices).toEqual([1]);
    expect(planSelectOptions(normalizeSelectOptions(['北京']), options, false).indices).toEqual([0]);
  });

  it('label 与 value 只按对应字段匹配', () => {
    const options = [option(0, '北京', 'beijing'), option(1, '上海', 'shanghai')];
    expect(planSelectOptions(normalizeSelectOptions([{ label: '上海' }]), options, false).indices).toEqual([1]);
    expect(planSelectOptions(normalizeSelectOptions([{ value: 'beijing' }]), options, false).indices).toEqual([0]);
    expect(planSelectOptions(normalizeSelectOptions([{ label: 'beijing' }]), options, false).indices).toEqual([]);
  });

  it('index 按零基序号匹配并跳过禁用项', () => {
    const options = [option(0, '甲', 'a'), option(1, '乙', 'b', true), option(2, '丙', 'c')];
    expect(planSelectOptions(normalizeSelectOptions([{ index: 2 }]), options, false).indices).toEqual([2]);
    const disabled = planSelectOptions(normalizeSelectOptions([{ index: 1 }]), options, false);
    expect(disabled.indices).toEqual([]);
    expect(disabled.missing).toEqual(['#1']);
  });

  it('单选只取第一个命中项，多选去重后全部命中', () => {
    const options = [option(0, '甲', 'same'), option(1, '乙', 'same'), option(2, '丙', 'other')];
    expect(planSelectOptions(normalizeSelectOptions(['same']), options, false).indices).toEqual([0]);
    expect(planSelectOptions(normalizeSelectOptions(['same', 'other']), options, true).indices).toEqual([0, 2]);
    expect(
      planSelectOptions(normalizeSelectOptions(['same', 'same', 'other']), options, true).indices,
    ).toEqual([0, 2]);
  });

  it('未命中的选项按原始写法回传', () => {
    const options = [option(0, '甲', 'a')];
    const plan = planSelectOptions(
      normalizeSelectOptions(['missing', { label: '无' }, { value: 'none' }, { index: 9 }]),
      options,
      false,
    );
    expect(plan.missing).toEqual(['"missing"', '"无"', '"none"', '#9']);
  });
});
