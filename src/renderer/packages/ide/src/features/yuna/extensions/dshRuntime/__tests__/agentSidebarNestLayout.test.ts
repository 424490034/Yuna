/**
 * @jest-environment node
 */
/**
 * Agent 左栏嵌套布局用例：会话列表与底部栏必须保持在同一纵向列。
 */
import fs from 'node:fs';
import path from 'node:path';

// 主样式文件绝对路径
const stylePath = path.join(
  process.cwd(),
  'src',
  'renderer',
  'packages',
  'ide',
  'src',
  'features',
  'yuna',
  'styles',
  'index.css',
);

/**
 * 读取指定选择器的首个样式声明块。
 * @param {string} selector 样式选择器文本
 * @returns {string} 完整 CSS 规则文本
 */
function readRuleBlock(selector: string): string {
  // 样式源码
  const css = fs.readFileSync(stylePath, 'utf8');
  // 规则选择器位置
  const selectorStart = css.indexOf(`${selector} {`);
  if (selectorStart < 0) {
    throw new Error(`未找到 ${selector} 样式规则`);
  }
  // 声明块起止位置
  const blockStart = css.indexOf('{', selectorStart);
  const blockEnd = css.indexOf('}', blockStart);
  return css.slice(selectorStart, blockEnd + 1);
}

describe('Agent 左栏嵌套布局', () => {
  it('左栏嵌套容器显式声明单列，避免隐式列拆分会话与底部栏', () => {
    const rule = readRuleBlock('.ref-left-agent-nest');
    expect(rule).toContain('display: grid;');
    expect(rule).toContain('grid-template-rows: minmax(0, 1fr) auto;');
    expect(rule).toContain('grid-template-columns: minmax(0, 1fr);');
  });

  it('设置通知与底部栏显式锁定同一网格列，自动落位不会避让出隐式列', () => {
    const noticeRule = readRuleBlock('.ref-agent-settings-notice');
    const footerRule = readRuleBlock('.ref-left-footer--agent');
    expect(noticeRule).toContain('grid-row: 2;');
    expect(noticeRule).toContain('grid-column: 1 / -1;');
    expect(footerRule).toContain('grid-row: 2;');
    expect(footerRule).toContain('grid-column: 1 / -1;');
  });
});
