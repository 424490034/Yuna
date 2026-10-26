// 引入待测的作用域改写内核
import { transformCss } from '../transform';
// 引入统计格式化方法
import { formatStats } from '../report';
// 引入统计类型
import type { SelectorStats } from '../transform';

// 断言默认无丢弃、无变量改写的小工具
function expectBaseStats(stats: SelectorStats): void {
  // 丢弃规则数为 0
  expect(stats.dropped).toBe(0);
}

// 作用域改写内核测试集
describe('transformCss', () => {
  // 规则 1：普通类选择器加作用域前缀
  it('为普通类选择器添加作用域前缀', () => {
    // 执行改写
    const result = transformCss('.bubble { color: red }');
    // 输出应加前缀
    expect(result.css.trim()).toBe('.yuna-scope .bubble { color: red }');
    // 前缀计数为 1
    expect(result.stats.prefixed).toBe(1);
    // 基础统计校验
    expectBaseStats(result.stats);
  });

  // 规则 2：根级重置规则整条丢弃
  it('丢弃 html 与 body 根级重置规则', () => {
    // 执行改写
    const result = transformCss('html, body { margin: 0 }');
    // 输出为空
    expect(result.css.trim()).toBe('');
    // 丢弃规则计数为 1
    expect(result.stats.dropped).toBe(1);
  });

  // 规则 2：通配符重置规则整条丢弃
  it('丢弃通配符重置规则', () => {
    // 执行改写
    const result = transformCss('* { box-sizing: border-box }');
    // 输出为空
    expect(result.css.trim()).toBe('');
    // 丢弃规则计数为 1
    expect(result.stats.dropped).toBe(1);
  });

  // 规则 3：:root 变量选择器改写
  it('把 :root 改写为作用域选择器', () => {
    // 执行改写
    const result = transformCss(':root { --a: 1 }');
    // 输出应保留变量并替换选择器
    expect(result.css.trim()).toBe('.yuna-scope { --a: 1 }');
    // 变量改写计数为 1
    expect(result.stats.rootVarRewrites).toBe(1);
    // 不应额外加前缀
    expect(result.stats.prefixed).toBe(0);
    // 基础统计校验
    expectBaseStats(result.stats);
  });

  // 规则 3：带属性的 :root 改写
  it('改写带属性的 :root 选择器', () => {
    // 执行改写
    const result = transformCss(":root[data-ui-style='mac-codex'] { --b: 2 }");
    // 输出应保留属性
    expect(result.css.trim()).toBe(
      ".yuna-scope[data-ui-style='mac-codex'] { --b: 2 }",
    );
    // 变量改写计数为 1
    expect(result.stats.rootVarRewrites).toBe(1);
  });

  // 规则 3：带属性与后代选择器的 :root 改写
  it('改写带属性与后代选择器的 :root', () => {
    // 执行改写
    const result = transformCss(
      ":root[data-color-scheme='dark'] .x { color: red }",
    );
    // 输出应保留后代选择器
    expect(result.css.trim()).toBe(
      ".yuna-scope[data-color-scheme='dark'] .x { color: red }",
    );
    // 变量改写计数为 1
    expect(result.stats.rootVarRewrites).toBe(1);
  });

  // 规则 3：:root 与 :not 组合改写
  it('改写 :root:not 组合选择器', () => {
    // 执行改写
    const result = transformCss(':root:not([data-color-scheme]) { --c: 3 }');
    // 输出应保留 :not
    expect(result.css.trim()).toBe(
      '.yuna-scope:not([data-color-scheme]) { --c: 3 }',
    );
    // 变量改写计数为 1
    expect(result.stats.rootVarRewrites).toBe(1);
  });

  // 规则 4：antd 选择器前缀化
  it('为 antd 选择器添加作用域前缀', () => {
    // 执行改写
    const result = transformCss('.ant-btn { color: blue }');
    // 输出应加前缀
    expect(result.css.trim()).toBe('.yuna-scope .ant-btn { color: blue }');
    // 前缀计数为 1
    expect(result.stats.prefixed).toBe(1);
  });

  // 幂等：重复改写不得重复加前缀
  it('重复改写保持幂等', () => {
    // 首次改写输入
    const first = transformCss('.bubble { color: red }');
    // 再次改写产物
    const second = transformCss(first.css);
    // CSS 保持一致
    expect(second.css.trim()).toBe(first.css.trim());
    // 二次改写前缀计数为 0
    expect(second.stats.prefixed).toBe(0);
  });

  // 递归：媒体查询内部应用同一套规则
  it('递归处理 @media 内部规则', () => {
    // 执行改写
    const result = transformCss('@media (min-width: 1px) { .a { color: red } }');
    // 内部选择器应加前缀
    expect(result.css.trim()).toBe(
      '@media (min-width: 1px) { .yuna-scope .a { color: red } }',
    );
    // 前缀计数为 1
    expect(result.stats.prefixed).toBe(1);
  });

  // @supports 内部递归处理
  it('递归处理 @supports 内部规则', () => {
    // 执行改写
    const result = transformCss('@supports (display: grid) { .b { color: red } }');
    // 内部选择器应加前缀
    expect(result.css.trim()).toBe(
      '@supports (display: grid) { .yuna-scope .b { color: red } }',
    );
  });

  // @layer 内部递归处理
  it('递归处理 @layer 内部规则', () => {
    // 执行改写
    const result = transformCss('@layer base { .c { color: red } }');
    // 内部选择器应加前缀
    expect(result.css.trim()).toBe(
      '@layer base { .yuna-scope .c { color: red } }',
    );
  });

  // @container 内部递归处理
  it('递归处理 @container 内部规则', () => {
    // 执行改写
    const result = transformCss('@container (min-width: 1px) { .d { color: red } }');
    // 内部选择器应加前缀
    expect(result.css.trim()).toBe(
      '@container (min-width: 1px) { .yuna-scope .d { color: red } }',
    );
  });

  // 跳过：关键帧内部不做改写
  it('关键帧内部保持原样', () => {
    // 关键帧源码
    const source = '@keyframes spin { from { opacity: 0 } to { opacity: 1 } }';
    // 执行改写
    const result = transformCss(source);
    // 输出与输入一致
    expect(result.css.trim()).toBe(source);
    // 前缀计数为 0
    expect(result.stats.prefixed).toBe(0);
  });

  // 跳过：字体声明内部不做改写
  it('@font-face 内部保持原样', () => {
    // 字体声明源码
    const source = "@font-face { font-family: 'X'; src: url('/x.woff2') }";
    // 执行改写
    const result = transformCss(source);
    // 输出与输入一致
    expect(result.css.trim()).toBe(source);
  });

  // 规则 5：html/body 祖先改写为作用域选择器
  it('把 body 祖先改写为作用域选择器', () => {
    // 执行改写
    const result = transformCss('body .wrap { color: red }');
    // 输出应改写祖先
    expect(result.css.trim()).toBe('.yuna-scope .wrap { color: red }');
    // 前缀计数为 0，因为已带作用域
    expect(result.stats.prefixed).toBe(0);
  });

  // 规则 5：html 祖先改写为作用域选择器
  it('把 html 祖先改写为作用域选择器', () => {
    // 执行改写
    const result = transformCss('html .wrap { color: red }');
    // 输出应改写祖先
    expect(result.css.trim()).toBe('.yuna-scope .wrap { color: red }');
  });

  // 注释保留校验
  it('保留源码注释', () => {
    // 执行改写
    const result = transformCss('/* 主题变量 */ :root { --a: 1 }');
    // 注释应保留
    expect(result.css).toContain('/* 主题变量 */');
  });

  // 多选择器混合时只丢弃根级重置部分
  it('混合选择器仅丢弃根级重置部分', () => {
    // 执行改写
    const result = transformCss('html, .bubble { color: red }');
    // 保留具体类选择器并加前缀
    expect(result.css.trim()).toBe('.yuna-scope .bubble { color: red }');
    // 规则未被整条丢弃
    expect(result.stats.dropped).toBe(0);
  });
});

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
