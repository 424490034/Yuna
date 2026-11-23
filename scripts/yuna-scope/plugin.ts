// 引入文件读取能力
import { readFileSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
// 引入 Vite 插件类型
import type { Plugin } from 'vite';
// 引入作用域改写内核
import { transformCss } from './transform';

// 虚拟模块对外暴露的导入 id
export const YUNA_SCOPE_VIRTUAL_ID = 'virtual:yuna-scope.css';
// 虚拟模块解析后的内部 id（\0 前缀避免被其它插件再次解析）
export const YUNA_SCOPE_RESOLVED_ID = '\0virtual:yuna-scope.css';

// info 轻量令牌虚拟模块：仅设计令牌与明暗主题变量，供辅助窗口（桌宠等）按需引用，
// info 避免为少量令牌引入完整作用域样式表
export const YUNA_TOKENS_VIRTUAL_ID = 'virtual:yuna-tokens.css';
// info 轻量令牌虚拟模块解析后的内部 id
export const YUNA_TOKENS_RESOLVED_ID = '\0virtual:yuna-tokens.css';

// 仓库根目录（本文件位于 scripts/yuna-scope）
const ROOT_DIR = path.resolve(__dirname, '..', '..');
// yuna 样式源目录
const YUNA_STYLE_DIR = path.join(
  ROOT_DIR,
  'src/renderer/packages/ide/src/features/yuna/styles',
);
// 源目录规范化路径前缀（带分隔符，避免同名前缀目录误命中）
const STYLE_DIR_PREFIX = `${path.resolve(YUNA_STYLE_DIR)}${path.sep}`;
// 参与作用域改写的源文件名（editor-layout 供主应用嵌入抽屉复用编辑器对话栏样式）
const SOURCE_FILE_NAMES = [
  'index',
  'tokens',
  'theme-dark',
  'theme-light',
  'motion',
  'mac-codex',
  'terminal-window',
  'appended',
  'editor-layout',
];

// 读取并改写全部源样式，拼接为单一 CSS 字符串
function buildScopedCss(): string {
  // 逐个文件读取并改写
  return SOURCE_FILE_NAMES.map((name) => {
    // 读取源文件文本
    const source = readFileSync(
      path.join(YUNA_STYLE_DIR, `${name}.css`),
      'utf8',
    );
    // 返回作用域改写结果
    return transformCss(source).css;
  }).join('\n');
}

// info 轻量令牌源文件名：仅设计令牌、明暗主题变量与动效曲线
const TOKENS_FILE_NAMES = ['tokens', 'theme-dark', 'theme-light', 'motion'];

// info 从完整样式表中提取顶层 :root 结构令牌块（圆角/字号/字体族等与明暗主题无关的固定值），
// info 这些令牌定义在 index.css 首块，轻量入口若不含它会回退到未定义（圆角丢失、字体回退）
function extractStructuralTokens(): string {
  const source = readFileSync(path.join(YUNA_STYLE_DIR, 'index.css'), 'utf8');
  const start = source.indexOf(':root {');
  if (start < 0) return '';
  // 按括号深度定位首块结尾，避免截断内嵌函数中的括号
  let depth = 0;
  let end = start;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  return source.slice(start, end);
}

// 读取并改写令牌样式，拼接为单一 CSS 字符串
function buildTokensCss(): string {
  const tokenSources = TOKENS_FILE_NAMES.map((name) =>
    readFileSync(path.join(YUNA_STYLE_DIR, `${name}.css`), 'utf8'),
  );
  // 结构令牌随其余令牌一并改写，保证轻量入口与主应用圆角/字号一致
  tokenSources.push(extractStructuralTokens());
  return tokenSources.map((source) => transformCss(source).css).join('\n');
}

// 创建 yuna 作用域样式虚拟模块插件
export function yunaScopePlugin(): Plugin {
  // 进程内缓存，避免同一实例重复解析改写
  let cachedCss: string | null = null;
  // 轻量令牌缓存
  let cachedTokensCss: string | null = null;

  // 读取缓存，未命中时构建并写入
  const loadScopedCss = (): string => {
    // 首次加载执行构建
    if (cachedCss === null) {
      cachedCss = buildScopedCss();
    }
    // 返回缓存内容
    return cachedCss;
  };

  // 读取轻量令牌缓存，未命中时构建并写入
  const loadTokensCss = (): string => {
    if (cachedTokensCss === null) {
      cachedTokensCss = buildTokensCss();
    }
    return cachedTokensCss;
  };

  // 返回插件实例
  return {
    // 插件名称
    name: 'yuna:scope-styles',
    // 前置执行，优先接管虚拟模块解析
    enforce: 'pre',
    // 解析虚拟模块 id
    resolveId(id) {
      // 完整作用域样式
      if (id === YUNA_SCOPE_VIRTUAL_ID) return YUNA_SCOPE_RESOLVED_ID;
      // 轻量令牌样式
      if (id === YUNA_TOKENS_VIRTUAL_ID) return YUNA_TOKENS_RESOLVED_ID;
      return null;
    },
    // 返回作用域样式内容
    load(id) {
      if (id === YUNA_SCOPE_RESOLVED_ID) return loadScopedCss();
      if (id === YUNA_TOKENS_RESOLVED_ID) return loadTokensCss();
      return null;
    },
    // 开发期监听源样式变化，触发失效与刷新
    configureServer(server) {
      // 显式监听源目录，未被打包图引用的文件同样能收到变化事件
      server.watcher.add(YUNA_STYLE_DIR);
      // 处理源文件变化
      const handleChange = (file: string): void => {
        // 规范化事件路径，兼容 Windows 反斜杠与相对路径
        const normalized = path.resolve(file);
        // 仅响应 yuna 源目录内的变化，避免降级宿主样式的原生 HMR
        if (!normalized.startsWith(STYLE_DIR_PREFIX)) {
          return;
        }
        // 仅响应 CSS 变化
        if (path.extname(normalized).toLowerCase() !== '.css') {
          return;
        }
        // 清空缓存，下次加载重新改写
        cachedCss = null;
        cachedTokensCss = null;
        // 使两个虚拟模块图节点失效
        for (const virtualId of [
          YUNA_SCOPE_RESOLVED_ID,
          YUNA_TOKENS_RESOLVED_ID,
        ]) {
          const mod = server.moduleGraph.getModuleById(virtualId);
          if (mod) {
            server.moduleGraph.invalidateModule(mod);
          }
        }
        // 无法精确定位模块实例时以整页刷新保底
        server.ws.send({ type: 'full-reload' });
      };
      // 注册变化监听
      server.watcher.on('change', handleChange);
    },
  };
}
