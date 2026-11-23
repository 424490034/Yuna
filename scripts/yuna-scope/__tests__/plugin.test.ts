// 引入文件读取能力
import { readFileSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
// 引入作用域改写内核模块，用于观察缓存是否重建
import * as transformModule from '../transform';
// 引入待测插件与虚拟模块 id 常量
import {
  YUNA_SCOPE_RESOLVED_ID,
  YUNA_SCOPE_VIRTUAL_ID,
  yunaScopePlugin,
} from '../plugin';

// 插件实例类型
type YunaPlugin = ReturnType<typeof yunaScopePlugin>;
// 简化后的 resolveId 钩子签名
type ResolveIdHook = (id: string) => string | null;
// 简化后的 load 钩子签名
type LoadHook = (id: string) => string | null;
// 简化后的 configureServer 钩子签名
type ConfigureServerHook = (server: FakeServer) => void;

// 伪 Vite dev server 最小结构（不依赖真实 chokidar）
interface FakeServer {
  // 文件监听器
  watcher: {
    add: (dir: string) => void;
    on: (event: string, handler: (file: string) => void) => void;
    emitChange: (file: string) => void;
  };
  // 模块图
  moduleGraph: {
    getModuleById: (id: string) => { id: string } | undefined;
    invalidateModule: (mod: { id: string }) => void;
  };
  // WebSocket 通道
  ws: { send: (payload: { type: string }) => void };
}

// 取出可调用的 resolveId 钩子
function createResolveId(plugin: YunaPlugin): ResolveIdHook {
  // 钩子必须为函数形态
  const hook = plugin.resolveId as unknown as ResolveIdHook | undefined;
  // 缺失时直接报错，避免测试静默通过
  if (typeof hook !== 'function') {
    throw new Error('resolveId 钩子必须以函数形态提供');
  }
  // 返回钩子调用器
  return hook;
}

// 取出可调用的 load 钩子
function createLoad(plugin: YunaPlugin): LoadHook {
  // 钩子必须为函数形态
  const hook = plugin.load as unknown as LoadHook | undefined;
  // 缺失时直接报错，避免测试静默通过
  if (typeof hook !== 'function') {
    throw new Error('load 钩子必须以函数形态提供');
  }
  // 返回钩子调用器
  return hook;
}

// 取出可调用的 configureServer 钩子
function createConfigureServer(plugin: YunaPlugin): ConfigureServerHook {
  // 钩子必须为函数形态
  const hook = plugin.configureServer as unknown as
    | ConfigureServerHook
    | undefined;
  // 缺失时直接报错，避免测试静默通过
  if (typeof hook !== 'function') {
    throw new Error('configureServer 钩子必须以函数形态提供');
  }
  // 返回钩子调用器
  return hook;
}

// 创建不依赖真实 chokidar 的伪 server
function createFakeServer() {
  // 事件处理器表
  const handlers = new Map<string, (file: string) => void>();
  // 模块节点
  const moduleNode = { id: YUNA_SCOPE_RESOLVED_ID };
  // 目录监听调用记录
  const add = jest.fn<void, [string]>();
  // 模块失效调用记录
  const invalidateModule = jest.fn<void, [{ id: string }]>();
  // WebSocket 发送记录
  const send = jest.fn<void, [{ type: string }]>();
  // 伪 server 实例
  const server: FakeServer = {
    watcher: {
      add,
      on(event, handler) {
        handlers.set(event, handler);
      },
      emitChange(file) {
        handlers.get('change')?.(file);
      },
    },
    moduleGraph: { getModuleById: () => moduleNode, invalidateModule },
    ws: { send },
  };
  // 返回伪 server 与断言句柄
  return { server, add, invalidateModule, send };
}

// Vite 虚拟模块插件测试集
describe('yunaScopePlugin', () => {
  // 插件基础配置校验
  it('声明插件名称与前置执行策略', () => {
    // 创建插件实例
    const plugin = yunaScopePlugin();
    expect(plugin.name).toBe('yuna:scope-styles');
    expect(plugin.enforce).toBe('pre');
    expect(plugin.apply).toBeUndefined();
  });

  // 规则 1：虚拟模块 id 解析
  it('把虚拟 id 解析为带 \\0 前缀的 resolved id', () => {
    // 取出解析钩子
    const resolveId = createResolveId(yunaScopePlugin());
    expect(resolveId(YUNA_SCOPE_VIRTUAL_ID)).toBe(YUNA_SCOPE_RESOLVED_ID);
    expect(resolveId('some-random-module')).toBeNull();
  });

  // 规则 2：加载产物包含作用域与关键变量
  it('加载作用域产物并包含关键变量', () => {
    // 取出加载钩子
    const load = createLoad(yunaScopePlugin());
    // 读取虚拟模块内容
    const css = load(YUNA_SCOPE_RESOLVED_ID);
    expect(typeof css).toBe('string');
    expect(css).toContain('.yuna-scope .');
    expect(css).toContain('.ant-modal');
    expect(css).toContain('--void-bg-0');
    expect(css).toContain('--surface-panel-bg');
    expect(load('some-random-module')).toBeNull();
  });

  // 规则 3：同一实例重复加载命中缓存
  it('同一实例重复加载返回严格相同字符串', () => {
    // 创建单个插件实例
    const plugin = yunaScopePlugin();
    // 取出加载钩子
    const load = createLoad(plugin);
    // 首次与二次加载
    const first = load(YUNA_SCOPE_RESOLVED_ID);
    const second = load(YUNA_SCOPE_RESOLVED_ID);
    expect(second).toBe(first);
  });

  // 规则 4：根级重置与 :root 不得泄漏到产物
  it('产物不包含裸 :root 与 html, body 重置', () => {
    // 取出加载钩子
    const load = createLoad(yunaScopePlugin());
    // 读取虚拟模块内容
    const css = load(YUNA_SCOPE_RESOLVED_ID);
    expect(css).not.toContain(':root {');
    expect(css).not.toContain('html, body');
  });

  // 规则 5：渲染器入口静态断言
  it('渲染器入口在 index.css 之后引入字体与虚拟模块', () => {
    // 入口文件绝对路径
    const entryFile = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      'src/renderer/index.tsx',
    );
    // 读取入口文件文本
    const entry = readFileSync(entryFile, 'utf8');
    // 四条 Inter 字重引入
    const fontImports = [
      "import '@fontsource/inter/400.css';",
      "import '@fontsource/inter/500.css';",
      "import '@fontsource/inter/600.css';",
      "import '@fontsource/inter/700.css';",
    ];
    for (const line of fontImports) {
      expect(entry).toContain(line);
    }
    expect(entry).toContain("import 'virtual:yuna-scope.css';");
    // 定位宿主全局样式与虚拟模块引入位置
    const hostCssIndex = entry.indexOf("import './index.css';");
    const virtualCssIndex = entry.indexOf("import 'virtual:yuna-scope.css';");
    expect(hostCssIndex).toBeGreaterThanOrEqual(0);
    expect(virtualCssIndex).toBeGreaterThan(hostCssIndex);
  });

  // 规则 6：变化监听的目录过滤
  it('仅 yuna 源目录内的 CSS 变化触发热更新', () => {
    // 监听改写内核调用次数，用于判定缓存是否重建
    const transformSpy = jest.spyOn(transformModule, 'transformCss');
    // 创建插件实例
    const plugin = yunaScopePlugin();
    // 取出加载与开发服务钩子
    const load = createLoad(plugin);
    const configureServer = createConfigureServer(plugin);
    // 创建伪 server
    const { server, add, invalidateModule, send } = createFakeServer();
    configureServer(server);
    expect(add).toHaveBeenCalledTimes(1);
    // 预热缓存，触发 9 次改写
    load(YUNA_SCOPE_RESOLVED_ID);
    expect(transformSpy).toHaveBeenCalledTimes(9);
    // yuna 目录内 CSS 路径与宿主全局样式路径
    const yunaCss = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      'src/renderer/packages/ide/src/features/yuna/styles/index.css',
    );
    const hostCss = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      'src/renderer/index.css',
    );
    // 触发 yuna 目录内 CSS 变化（完整作用域与轻量令牌两个虚拟模块各失效一次）
    server.watcher.emitChange(yunaCss);
    expect(invalidateModule).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith({ type: 'full-reload' });
    // 缓存已清空，再次加载触发第二轮 9 次改写
    load(YUNA_SCOPE_RESOLVED_ID);
    expect(transformSpy).toHaveBeenCalledTimes(18);
    // 触发宿主样式变化，不得失效、刷新或清空缓存
    server.watcher.emitChange(hostCss);
    expect(invalidateModule).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
    load(YUNA_SCOPE_RESOLVED_ID);
    expect(transformSpy).toHaveBeenCalledTimes(18);
    // 恢复原始实现
    transformSpy.mockRestore();
  });
});
