// 引入统计格式化方法
import { formatStats } from '../report';
// 引入统计类型
import type { SelectorStats } from '../transform';

// 统计格式化测试集
describe('formatStats', () => {
  // 输出 markdown 片段校验
  it('生成包含表头与四行统计的 markdown', () => {
    // 构造统计对象
    const stats: SelectorStats = {
      total: 10,
      prefixed: 6,
      dropped: 2,
      rootVarRewrites: 1,
    };
    // 格式化输出
    const text = formatStats(stats, '样式作用域');
    // 标题使用传入 label
    expect(text).toContain('样式作用域');
    // 表头固定
    expect(text).toContain('| 指标 | 数值 |');
    // 四行统计数值齐全
    expect(text).toContain('| 选择器总数 | 10 |');
    expect(text).toContain('| 已加前缀 | 6 |');
    expect(text).toContain('| 已丢弃规则 | 2 |');
    expect(text).toContain('| :root 变量改写 | 1 |');
  });
});
