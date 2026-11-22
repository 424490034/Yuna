import fs from 'node:fs';
import path from 'node:path';

/** Web 静态目录 */
const webDir = path.join(__dirname, '..', 'web');

/**
 * 读取 Web 样式文件
 * @param name 文件名
 * @returns 文件内容
 */
const readWebFile = (name: string): string =>
  fs.readFileSync(path.join(webDir, name), 'utf8');

/**
 * 提取 CSS 变量声明
 * @param block 选择器块内容
 * @returns 变量映射
 */
const parseVariables = (block: string): Map<string, string> => {
  const variables = new Map<string, string>();
  const pattern = /--([\w-]+):\s*([^;]+);/g;
  let match = pattern.exec(block);
  while (match) {
    variables.set(match[1], match[2].trim());
    match = pattern.exec(block);
  }
  return variables;
};

/**
 * 提取首个匹配选择器块
 * @param css 样式文本
 * @param selector 选择器正则
 * @returns 块内容
 */
const extractBlock = (css: string, selector: RegExp): string => {
  const match = css.match(new RegExp(`${selector.source}\\s*\\{([\\s\\S]*?)\\}`));
  return match ? match[1] : '';
};

/**
 * 递归解析变量引用
 * @param variables 变量映射
 * @param name 变量名
 * @returns 最终值
 */
const resolveVariable = (
  variables: Map<string, string>,
  name: string,
): string => {
  const raw = variables.get(name) || '';
  const match = raw.match(/^var\(--([\w-]+)\)$/);
  return match ? resolveVariable(variables, match[1]) : raw;
};

/**
 * 将十六进制颜色转换为相对亮度
 * @param hex 颜色值
 * @returns 相对亮度
 */
const relativeLuminance = (hex: string): number => {
  let value = hex.trim().replace('#', '');
  if (value.length === 3) {
    value = value
      .split('')
      .map((char) => char + char)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`无法解析颜色: ${hex}`);
  }
  const channels = [0, 2, 4].map((offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4);
  });
  return (
    0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  );
};

/**
 * 计算 WCAG 对比度
 * @param foreground 前景色
 * @param background 背景色
 * @returns 对比度
 */
const contrastRatio = (foreground: string, background: string): number => {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
};

/** 基础样式文本 */
const baseCss = readWebFile('base.css');
/** 深色主题变量 */
const darkVariables = parseVariables(extractBlock(baseCss, /:root/));
/** 浅色主题覆盖变量 */
const lightOverrides = parseVariables(
  extractBlock(baseCss, /:root\[data-theme='light'\]/),
);
/** 系统浅色主题覆盖变量 */
const systemLightOverrides = parseVariables(
  extractBlock(baseCss, /:root:not\(\[data-theme\]\)/),
);

/**
 * 叠加变量映射
 * @param base 基础变量
 * @param overrides 覆盖变量
 * @returns 合并结果
 */
const mergeVariables = (
  base: Map<string, string>,
  overrides: Map<string, string>,
): Map<string, string> => new Map([...base, ...overrides]);

/** 浅色主题变量 */
const lightVariables = mergeVariables(darkVariables, lightOverrides);
/** 系统浅色主题变量 */
const systemLightVariables = mergeVariables(
  darkVariables,
  systemLightOverrides,
);

/**
 * 断言变量之间存在足够对比度
 * @param variables 变量映射
 * @param foreground 前景变量名
 * @param background 背景变量名
 * @param minimum 最低对比度
 */
const expectContrast = (
  variables: Map<string, string>,
  foreground: string,
  background: string,
  minimum: number,
): void => {
  const ratio = contrastRatio(
    resolveVariable(variables, foreground),
    resolveVariable(variables, background),
  );
  expect(ratio).toBeGreaterThanOrEqual(minimum);
};

describe('web 主题静态对比度', () => {
  it('深色与浅色主题均声明必要颜色变量', () => {
    const required = [
      'bg',
      'panel',
      'fg',
      'fg-muted',
      'accent',
      'accent-strong',
      'accent-deep',
      'on-accent',
      'danger',
      'ok',
      'warn',
    ];
    [darkVariables, lightVariables].forEach((variables) => {
      required.forEach((name) => {
        expect(resolveVariable(variables, name)).toMatch(/^#[0-9a-fA-F]{3,6}$/);
      });
    });
  });

  it('正文与弱化文本在深浅主题达到 AA 对比度', () => {
    [darkVariables, lightVariables].forEach((variables) => {
      expectContrast(variables, 'fg', 'bg', 4.5);
      expectContrast(variables, 'fg', 'panel', 4.5);
      expectContrast(variables, 'fg-muted', 'bg', 4.5);
      expectContrast(variables, 'fg-muted', 'panel', 4.5);
    });
  });

  it('面板强调背景上的文本达到 AA 对比度', () => {
    [darkVariables, lightVariables].forEach((variables) => {
      expectContrast(variables, 'fg', 'panel-strong', 4.5);
      expectContrast(variables, 'fg-muted', 'panel-strong', 4.5);
      expectContrast(variables, 'danger', 'panel-strong', 4.5);
      expectContrast(variables, 'ok', 'panel-strong', 4.5);
      expectContrast(variables, 'warn', 'panel-strong', 4.5);
    });
  });

  it('语义色文本在深浅主题达到 AA 对比度', () => {
    [darkVariables, lightVariables].forEach((variables) => {
      expectContrast(variables, 'accent', 'panel', 4.5);
      expectContrast(variables, 'danger', 'panel', 4.5);
      expectContrast(variables, 'ok', 'panel', 4.5);
      expectContrast(variables, 'warn', 'panel', 4.5);
    });
  });

  it('按钮与激活标签的填充色达到 AA 文本对比度', () => {
    [darkVariables, lightVariables].forEach((variables) => {
      expectContrast(variables, 'on-accent', 'accent-strong', 4.5);
      expectContrast(variables, 'on-accent', 'accent-deep', 4.5);
    });
  });

  it('焦点环与背景达到非文本对比度', () => {
    [darkVariables, lightVariables].forEach((variables) => {
      expectContrast(variables, 'focus-ring', 'bg', 3);
      expectContrast(variables, 'accent', 'bg', 3);
    });
  });

  it('系统浅色变量与显式浅色主题保持一致', () => {
    ['bg', 'panel', 'fg', 'fg-muted', 'accent', 'accent-strong', 'accent-deep', 'on-accent'].forEach(
      (name) => {
        expect(resolveVariable(systemLightVariables, name)).toBe(
          resolveVariable(lightVariables, name),
        );
      },
    );
  });

  it('按钮与标签使用高对比填充变量', () => {
    const components = readWebFile('components.css');
    const features = readWebFile('features.css');
    expect(components).toMatch(
      /button \{[\s\S]*?background: var\(--accent-strong\)/,
    );
    expect(components).toMatch(
      /button:hover \{[\s\S]*?background: var\(--accent-deep\)/,
    );
    expect(features).toMatch(
      /\.tab--active \{[\s\S]*?background: var\(--accent-strong\)/,
    );
    expect(features).toMatch(
      /\.tab--active:hover \{[\s\S]*?background: var\(--accent-deep\)/,
    );
  });
});
