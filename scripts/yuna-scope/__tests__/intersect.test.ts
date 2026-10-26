// 引入待测的作用域交集检测能力
import { findConflicts, findLeaks } from '../intersect';

// 入站污染检测测试集
describe('findConflicts', () => {
  // 用例 1：宿主全局类与作用域类相交时命中 host
  it('命中宿主未作用域化的同类选择器', () => {
    // 作用域产物
    const scoped = '.yuna-scope .active { color: red }';
    // 宿主全局样式
    const host = '.active { color: red }';
    // 应输出一条 host 冲突
    expect(findConflicts(scoped, host)).toEqual([
      { selector: '.active', source: 'host' },
    ]);
  });

  // 用例 2：宿主选择器已作用域化时不算冲突
  it('忽略已作用域化的宿主选择器', () => {
    // 作用域产物
    const scoped = '.yuna-scope .active { color: red }';
    // 宿主选择器已带作用域前缀
    const host = '.yuna-scope .active { color: red }';
    // 不应有冲突
    expect(findConflicts(scoped, host)).toEqual([]);
  });

  // 用例 4：工具类仅输出命中项
  it('仅输出与 yuna 类名相交的工具类', () => {
    // 作用域产物
    const scoped = '.yuna-scope .bubble { color: red }';
    // 工具类候选
    const utilities = ['flex', 'bubble'];
    // 仅 bubble 命中且来源为 tailwind
    expect(findConflicts(scoped, '', utilities)).toEqual([
      { selector: '.bubble', source: 'tailwind' },
    ]);
  });

  // 用例 6：:not 参数内的类参与比较
  it('把 :not 参数内的类纳入 class 集合比较', () => {
    // 作用域产物中 :not 参数含 bubble
    const scoped = '.yuna-scope .x:not(.bubble) { color: red }';
    // 工具类候选
    const utilities = ['bubble'];
    // 应命中 tailwind 冲突
    expect(findConflicts(scoped, '', utilities)).toEqual([
      { selector: '.bubble', source: 'tailwind' },
    ]);
  });

  // 用例 6 补充：宿主 :not 参数内的类同样参与比较
  it('把宿主 :not 参数内的类纳入比较', () => {
    // 作用域产物
    const scoped = '.yuna-scope .bubble { color: red }';
    // 宿主选择器仅含 :not 参数
    const host = ':not(.bubble) { color: blue }';
    // 应命中 host 冲突
    expect(findConflicts(scoped, host)).toEqual([
      { selector: '.bubble', source: 'host' },
    ]);
  });

  // 去重：多个宿主选择器命中同一类名只输出一条
  it('同一类名的宿主冲突只输出一条', () => {
    // 作用域产物
    const scoped = '.yuna-scope .active { color: red }';
    // 两条宿主选择器都命中 active
    const host = '.active { color: red }\n.wrap .active { color: blue }';
    // 仅输出一条
    expect(findConflicts(scoped, host)).toHaveLength(1);
  });

  // 属性选择器内容不参与类名比较
  it('属性选择器中的文本不参与类名比较', () => {
    // 作用域产物
    const scoped = '.yuna-scope .a { color: red }';
    // 宿主仅含属性选择器文本
    const host = '[href=".a"] { color: blue }';
    // 不应有冲突
    expect(findConflicts(scoped, host)).toEqual([]);
  });
});

// 出站泄漏检测测试集
describe('findLeaks', () => {
  // 用例 3：未前缀选择器判泄漏
  it('返回未作用域化的选择器', () => {
    // 产物中 bubble 未前缀
    expect(findLeaks('.bubble { color: red }')).toEqual(['.bubble']);
  });

  // 用例 5：关键帧内部不判泄漏
  it('@keyframes 内部不判泄漏', () => {
    // 关键帧选择器 from/to 不应上报
    const css = '@keyframes spin { from { opacity: 0 } to { opacity: 1 } }';
    // 无泄漏
    expect(findLeaks(css)).toEqual([]);
  });

  // 已作用域化的选择器不算泄漏
  it('已作用域化选择器不判泄漏', () => {
    // 带前缀的选择器
    expect(findLeaks('.yuna-scope .a { color: red }')).toEqual([]);
  });

  // 多选择器规则逐条判定
  it('多选择器规则逐条判定泄漏', () => {
    // 一条规则中混入未前缀选择器
    const css = '.a, .yuna-scope .b { color: red }';
    // 仅上报未前缀部分
    expect(findLeaks(css)).toEqual(['.a']);
  });
});
