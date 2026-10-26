// 引入文件读取能力
import { readFileSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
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

// Vite 虚拟模块插件测试集
describe('yunaScopePlugin', () => {
  // 插件基础配置校验
  it('声明插件名称与前置执行策略', () => {
    // 创建插件实例
    const plugin = yunaScopePlugin();
    // 名称需与作用域样式用途一致
    expect(plugin.name).toBe('yuna:scope-styles');
    // 需前置执行以优先接管虚拟模块
    expect(plugin.enforce).toBe('pre');
    // 不限制生效阶段，dev 与 build 均启用
    expect(plugin.apply).toBeUndefined();
  });

  // 规则 1：虚拟模块 id 解析
  it('把虚拟 id 解析为带 \\0 前缀的 resolved id', () => {
    // 取出解析钩子
    const resolveId = createResolveId(yunaScopePlugin());
    // 虚拟 id 命中约定常量
    expect(resolveId(YUNA_SCOPE_VIRTUAL_ID)).toBe(YUNA_SCOPE_RESOLVED_ID);
    // 无关 id 不接管
    expect(resolveId('some-random-module')).toBeNull();
  });

  // 规则 2：加载产物包含作用域与关键变量
  it('加载作用域产物并包含关键变量', () => {
    // 取出加载钩子
    const load = createLoad(yunaScopePlugin());
    // 读取虚拟模块内容
    const css = load(YUNA_SCOPE_RESOLVED_ID);
    // 产物必须存在
    expect(typeof css).toBe('string');
    // 选择器已加作用域前缀
    expect(css).toContain('.yuna-scope .');
    // antd 类名保留在作用域产物中
    expect(css).toContain('.ant-modal');
    // 主题变量来自 index.css
    expect(css).toContain('--void-bg-0');
    // 面板变量来自 tokens.css
    expect(css).toContain('--surface-panel-bg');
    // 无关 id 不返回内容
    expect(load('some-random-module')).toBeNull();
  });

  // 规则 3：同一实例重复加载命中缓存
  it('同一实例重复加载返回严格相同字符串', () => {
    // 创建单个插件实例
    const plugin = yunaScopePlugin();
    // 取出加载钩子
    const load = createLoad(plugin);
    // 首次加载
    const first = load(YUNA_SCOPE_RESOLVED_ID);
    // 二次加载
    const second = load(YUNA_SCOPE_RESOLVED_ID);
    // 内容必须严格相等（同一字符串引用）
    expect(second).toBe(first);
  });

  // 规则 4：根级重置与 :root 不得泄漏到产物
  it('产物不包含裸 :root 与 html, body 重置', () => {
    // 取出加载钩子
    const load = createLoad(yunaScopePlugin());
    // 读取虚拟模块内容
    const css = load(YUNA_SCOPE_RESOLVED_ID);
    // 不得保留未加作用域的 :root 规则
    expect(css).not.toContain(':root {');
    // 不得保留 html 与 body 组合重置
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
    // 逐个断言字体引入存在
    for (const line of fontImports) {
      expect(entry).toContain(line);
    }
    // 虚拟模块引入存在
    expect(entry).toContain("import 'virtual:yuna-scope.css';");
    // 定位宿主全局样式引入位置
    const hostCssIndex = entry.indexOf("import './index.css';");
    // 定位虚拟模块引入位置
    const virtualCssIndex = entry.indexOf("import 'virtual:yuna-scope.css';");
    // 宿主样式必须先于作用域样式加载
    expect(hostCssIndex).toBeGreaterThanOrEqual(0);
    // 虚拟模块必须位于宿主样式之后
    expect(virtualCssIndex).toBeGreaterThan(hostCssIndex);
  });
});
