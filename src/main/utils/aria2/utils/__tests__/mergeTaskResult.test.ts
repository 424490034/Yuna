import { mergeTaskResult } from '../index';

describe('mergeTaskResult', () => {
  // 空 multicall 结果不应产生任何任务
  it('空结果返回空数组', () => {
    expect(mergeTaskResult([])).toEqual([]);
    expect(mergeTaskResult([[[]], [[]]])).toEqual([]);
  });

  // 解包单元素结果包装并展开任务列表
  it('展开 multicall 包装后的任务列表', () => {
    const first = { gid: 'a' };
    const second = { gid: 'b' };

    expect(
      mergeTaskResult([[first], [second]]),
    ).toEqual([first, second]);
    expect(
      mergeTaskResult([[[first, second]], [[]]]),
    ).toEqual([first, second]);
  });

  // 保留错误对象等非数组结果
  it('保留单元素包装中的错误对象', () => {
    const fault = { faultCode: 1, faultString: 'error' };
    expect(mergeTaskResult([[fault]])).toEqual([fault]);
  });
});
