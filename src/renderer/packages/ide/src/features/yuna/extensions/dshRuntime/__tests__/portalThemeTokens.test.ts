/**
 * @jest-environment node
 */
/**
 * 文档传送门主题令牌用例：插件浮层挂到 body 后仍须命中 DSH 别名映射。
 */
import fs from 'node:fs';
import path from 'node:path';

// 主题样式文件绝对路径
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
 * 读取 DSH 主题别名定义块。
 * @returns {string} 别名定义块源码
 */
function readThemeAliasBlock(): string {
  // 别名层的固定起始选择器
  const marker = '.ref-plugin-slot-scope,\n.yuna-scope,\n[data-document-portal],';
  // 读取完整样式源码
  const css = fs.readFileSync(stylePath, 'utf8');
  // 别名层位置
  const start = css.indexOf(marker);
  if (start < 0) {
    throw new Error('未找到带文档传送门的 DSH 主题别名作用域');
  }
  // 声明块起始位置
  const open = css.indexOf('{', start);
  // 声明块结束位置
  const close = css.indexOf('}', open);
  return css.slice(start, close + 1);
}

describe('文档传送门主题令牌', () => {
  it('app-cast 浮层使用的 DSH 令牌在传送门作用域内映射到宿主主题', () => {
    const block = readThemeAliasBlock();
    expect(block).toContain('--dsw-alias-bg-layer-2: var(--void-bg-2);');
    expect(block).toContain('--dsw-alias-border-l2: var(--void-border);');
    expect(block).toContain('--dsw-alias-label-primary: var(--void-fg-0);');
    expect(block).toContain('--dsw-alias-label-secondary: var(--void-fg-1);');
    expect(block).toContain('--dsw-alias-button-floating-fill: var(--void-bg-2);');
    expect(block).toContain('--dsw-elevation-prominent: var(--void-shadow-card);');
    expect(block).toContain('--dsw-elevation-panel: var(--void-shadow-card);');
    expect(block).toContain('--dsw-radius-panel: var(--void-radius-lg);');
  });
});
