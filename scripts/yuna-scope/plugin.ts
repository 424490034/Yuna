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

// 创建 yuna 作用域样式虚拟模块插件
export function yunaScopePlugin(): Plugin {
  // 进程内缓存，避免同一实例重复解析改写
  let cachedCss: string | null = null;

  // 读取缓存，未命中时构建并写入
  const loadScopedCss = (): string => {
    // 首次加载执行构建
    if (cachedCss === null) {
      cachedCss = buildScopedCss();
    }
    // 返回缓存内容
    return cachedCss;
  };

  // 返回插件实例
  return {
    // 插件名称
    name: 'yuna:scope-styles',
    // 前置执行，优先接管虚拟模块解析
    enforce: 'pre',
    // 解析虚拟模块 id
    resolveId(id) {
      // 仅接管约定的虚拟模块 id
      return id === YUNA_SCOPE_VIRTUAL_ID ? YUNA_SCOPE_RESOLVED_ID : null;
    },
    // 返回作用域样式内容
    load(id) {
      // 非虚拟模块 id 交回后续插件
      return id === YUNA_SCOPE_RESOLVED_ID ? loadScopedCss() : null;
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
        // 使虚拟模块图节点失效
        const mod = server.moduleGraph.getModuleById(YUNA_SCOPE_RESOLVED_ID);
        // 命中模块时执行失效
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        // 无法精确定位模块实例时以整页刷新保底
        server.ws.send({ type: 'full-reload' });
      };
      // 注册变化监听
      server.watcher.on('change', handleChange);
    },
  };
}
