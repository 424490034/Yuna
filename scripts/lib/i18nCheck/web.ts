import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

/** Web 静态目录 */
export const WEB_ROOT = 'src/server/web';

/** Web 字典文件 */
export const WEB_MESSAGES_FILE = 'i18n.messages.js';

/** 中文匹配 */
const HAN = /[\u4e00-\u9fff]/;

/** 占位符匹配 */
const PLACEHOLDER = /\{(\d+|[A-Za-z_]\w*)\}/g;

/** 需要翻译的 HTML 属性 */
const HTML_TEXT_ATTRIBUTES = ['aria-label', 'placeholder', 'title', 'alt'];

/** Web 文案资源包 */
export interface WebMessages {
  /** 英文字典 */
  en: Record<string, string>;
  /** 动态片段 */
  fragments: Array<[string, string]>;
}

/** Web 脚本检查参数 */
interface WebScriptParams {
  /** 文件路径 */
  filePath: string;
  /** 源码 */
  source: string;
  /** 文案资源包 */
  messages: WebMessages;
}

/** Web HTML 检查参数 */
interface WebMarkupParams {
  /** 文件路径 */
  filePath: string;
  /** 源码 */
  source: string;
  /** 文案资源包 */
  messages: WebMessages;
}

/** Web 目录检查参数 */
interface WebCheckOptions {
  /** 静态目录 */
  rootDir?: string;
}

/** Web 资源包全局对象 */
interface MessageGlobal {
  /** 文案资源包 */
  YunaI18nMessages?: WebMessages;
}

/** 资源包沙箱 */
interface MessageSandbox {
  /** 模拟 window */
  window: MessageGlobal;
}

/**
 * 读取 Web 文案资源包
 * @param filePath 字典文件路径
 * @returns 文案资源包
 */
export const loadWebMessages = (filePath?: string): WebMessages => {
  const target =
    filePath ?? path.join(process.cwd(), WEB_ROOT, WEB_MESSAGES_FILE);
  const source = fs.readFileSync(target, 'utf8');
  const sandbox: MessageSandbox = { window: {} };
  vm.runInNewContext(source, sandbox, { timeout: 1000 });
  const pack = sandbox.window.YunaI18nMessages;
  if (!pack) {
    throw new Error(`未读取到 Web 文案资源包: ${target}`);
  }
  return {
    en: pack.en ?? {},
    fragments: pack.fragments ?? [],
  };
};

/**
 * 创建文案翻译器
 * @param messages 文案资源包
 * @returns 翻译函数
 */
const createTranslator = (messages: WebMessages): ((value: string) => string) => {
  const fragments = messages.fragments
    .slice()
    .sort((left, right) => right[0].length - left[0].length);
  const translateLiteral = (value: string): string => {
    if (Object.prototype.hasOwnProperty.call(messages.en, value)) {
      return messages.en[value];
    }
    let output = value;
    for (const [source, target] of fragments) {
      if (output.indexOf(source) >= 0) {
        output = output.split(source).join(target);
      }
    }
    return output;
  };
  return (value: string): string => {
    if (value === '') {
      return value;
    }
    if (Object.prototype.hasOwnProperty.call(messages.en, value)) {
      return messages.en[value];
    }
    if (value.indexOf('{') < 0) {
      return translateLiteral(value);
    }
    const tokens: string[] = [];
    const masked = value.replace(PLACEHOLDER, (match) => {
      tokens.push(match);
      return `\uE000${tokens.length - 1}\uE000`;
    });
    return translateLiteral(masked).replace(
      /\uE000(\d+)\uE000/g,
      (_match, index: string) => tokens[Number(index)],
    );
  };
};

/**
 * 判断文案是否已完整翻译
 * @param value 源文案
 * @param translate 翻译函数
 * @returns 是否已完整翻译
 */
const isTranslatable = (
  value: string,
  translate: (text: string) => string,
): boolean => !HAN.test(translate(value));

/**
 * 判断节点是否为文本字面量
 * @param node 节点
 * @returns 是否为文本字面量
 */
const isTextLiteral = (
  node: ts.Node,
): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
  ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

/**
 * 展开加号拼接表达式
 * @param node 节点
 * @returns 拼接片段
 */
const flattenPlus = (node: ts.Node): ts.Node[] => {
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    return [...flattenPlus(node.left), ...flattenPlus(node.right)];
  }
  return [node];
};

/**
 * 判断加号表达式是否嵌套在另一加号表达式中
 * @param node 节点
 * @returns 是否嵌套
 */
const isNestedPlus = (node: ts.Node): boolean => {
  const parent = node.parent;
  return Boolean(
    parent &&
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.PlusToken,
  );
};

/**
 * 计算源码行号
 * @param source 源码
 * @param index 字符索引
 * @returns 行号
 */
const lineOf = (source: string, index: number): number => {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor += 1) {
    if (source[cursor] === '\n') {
      line += 1;
    }
  }
  return line;
};

/**
 * 格式化违规记录
 * @param filePath 文件路径
 * @param line 行号
 * @param label 说明
 * @returns 违规记录
 */
const formatViolation = (
  filePath: string,
  line: number,
  label: string,
): string => `${path.relative(process.cwd(), filePath)}:${line} ${label}`;

/**
 * 检查 Web 脚本中的未翻译文案
 * @param params 检查参数
 * @returns 违规记录
 */
export const validateWebScript = (params: WebScriptParams): string[] => {
  const { filePath, source, messages } = params;
  const translate = createTranslator(messages);
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const errors: string[] = [];
  const skipLiterals = new Set<number>();
  const report = (node: ts.Node, label: string): void => {
    const position = sourceFile.getLineAndCharacterOfPosition(
      node.getStart(sourceFile),
    );
    errors.push(formatViolation(filePath, position.line + 1, label));
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      !isNestedPlus(node)
    ) {
      const parts = flattenPlus(node);
      const textParts = parts.filter(isTextLiteral);
      const hasDynamic = parts.some((part) => !isTextLiteral(part));
      if (hasDynamic && textParts.some((part) => HAN.test(part.text))) {
        let placeholderIndex = 0;
        const combined = parts
          .map((part) => {
            if (isTextLiteral(part)) {
              return part.text;
            }
            placeholderIndex += 1;
            return `{${placeholderIndex - 1}}`;
          })
          .join('');
        if (!isTranslatable(combined, translate)) {
          report(node, `动态拼接文案未完整翻译: ${combined}`);
        }
        textParts.forEach((part) => skipLiterals.add(part.pos));
      }
    }
    if (ts.isTemplateExpression(node)) {
      let placeholderIndex = 0;
      let combined = node.head.text;
      for (const span of node.templateSpans) {
        combined += `{${placeholderIndex}}${span.literal.text}`;
        placeholderIndex += 1;
      }
      if (HAN.test(combined) && !isTranslatable(combined, translate)) {
        report(node, `动态拼接文案未完整翻译: ${combined}`);
      }
    }
    if (
      isTextLiteral(node) &&
      HAN.test(node.text) &&
      !skipLiterals.has(node.pos) &&
      !isTranslatable(node.text, translate)
    ) {
      report(node, `硬编码文案: ${node.text}`);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return errors;
};

/**
 * 将标记区域替换为空白并保留换行
 * @param value 源码片段
 * @returns 等长空白
 */
const maskRegion = (value: string): string => value.replace(/[^\n]/g, ' ');

/**
 * 检查 Web HTML 中的未翻译文案与属性
 * @param params 检查参数
 * @returns 违规记录
 */
export const validateWebMarkup = (params: WebMarkupParams): string[] => {
  const { filePath, source, messages } = params;
  const translate = createTranslator(messages);
  const errors: string[] = [];
  const cleaned = source
    .replace(/<!--[\s\S]*?-->/g, maskRegion)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, maskRegion)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, maskRegion);
  const textPattern = />([^<>]*)</g;
  let textMatch = textPattern.exec(cleaned);
  while (textMatch) {
    const text = textMatch[1].replace(/\s+/g, ' ').trim();
    if (text && HAN.test(text) && !isTranslatable(text, translate)) {
      errors.push(
        formatViolation(
          filePath,
          lineOf(cleaned, textMatch.index),
          `硬编码文案: ${text}`,
        ),
      );
    }
    textMatch = textPattern.exec(cleaned);
  }
  const attributePattern = new RegExp(
    `\\b(${HTML_TEXT_ATTRIBUTES.join('|')})\\s*=\\s*(["'])([\\s\\S]*?)\\2`,
    'gi',
  );
  let attributeMatch = attributePattern.exec(cleaned);
  while (attributeMatch) {
    const name = attributeMatch[1];
    const text = attributeMatch[3].trim();
    if (text && HAN.test(text) && !isTranslatable(text, translate)) {
      errors.push(
        formatViolation(
          filePath,
          lineOf(cleaned, attributeMatch.index),
          `硬编码属性 ${name}: ${text}`,
        ),
      );
    }
    attributeMatch = attributePattern.exec(cleaned);
  }
  return errors;
};

/**
 * 检查 Web 静态目录中的未翻译文案
 * @param options 检查参数
 * @returns 违规记录
 */
export const validateWebI18n = (options: WebCheckOptions = {}): string[] => {
  const rootDir = options.rootDir ?? path.join(process.cwd(), WEB_ROOT);
  const messages = loadWebMessages(path.join(rootDir, WEB_MESSAGES_FILE));
  const errors: string[] = [];
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name === WEB_MESSAGES_FILE) {
      continue;
    }
    const filePath = path.join(rootDir, entry.name);
    const source = fs.readFileSync(filePath, 'utf8');
    if (entry.name.endsWith('.js')) {
      errors.push(...validateWebScript({ filePath, source, messages }));
    } else if (entry.name.endsWith('.html')) {
      errors.push(...validateWebMarkup({ filePath, source, messages }));
    }
  }
  return errors;
};
