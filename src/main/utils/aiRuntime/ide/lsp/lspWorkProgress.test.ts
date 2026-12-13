/**
 * @jest-environment node
 */
// info LSP 工作进度（$/progress）记录与描述单元测试
import { applyWorkProgress, describeActiveProgress, type LspWorkProgress } from './lspWorkProgress';

describe('applyWorkProgress', () => {
  // info 只覆盖服务器实际提供的字段，缺省字段保持原值
  it('仅更新提供的字段', () => {
    const progress: LspWorkProgress = { title: 'importing', message: 'a', percentage: 10 };
    applyWorkProgress(progress, { message: 'b' });
    expect(progress).toEqual({ title: 'importing', message: 'b', percentage: 10 });
  });

  // info 非字符串/非数字字段被忽略
  it('忽略类型非法的字段', () => {
    const progress: LspWorkProgress = { title: 'x' };
    applyWorkProgress(progress, { title: 123, message: null, percentage: '50' });
    expect(progress).toEqual({ title: 'x' });
  });
});

describe('describeActiveProgress', () => {
  // info 标题与百分比合并为一段
  it('标题与百分比合并', () => {
    expect(describeActiveProgress([{ title: 'importing Gradle project', percentage: 45 }])).toBe(
      'importing Gradle project (45%)',
    );
  });

  // info 标题与消息以冒号连接，百分比四舍五入
  it('标题消息与四舍五入百分比', () => {
    expect(describeActiveProgress([{ title: 'indexing', message: '3/10', percentage: 33.6 }])).toBe(
      'indexing: 3/10 (34%)',
    );
  });

  // info 多个 token 以分号连接
  it('多进度以分号连接', () => {
    expect(
      describeActiveProgress([
        { title: 'importing', percentage: 10 },
        { title: 'indexing', percentage: 50 },
      ]),
    ).toBe('importing (10%); indexing (50%)');
  });

  // info 空字段回落 working，空集合返回 undefined
  it('空字段回落 working，无进度返回 undefined', () => {
    expect(describeActiveProgress([{}])).toBe('working');
    expect(describeActiveProgress([])).toBeUndefined();
  });
});
