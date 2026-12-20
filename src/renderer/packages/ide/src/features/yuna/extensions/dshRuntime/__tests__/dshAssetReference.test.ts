/**
 * @jest-environment jsdom
 */
/**
 * U-assets 渲染层用例：require.asset 把包内引用翻译成宿主分发 URL。
 */
import {
  installDshModuleLoader,
  evaluateDshModuleGraph,
  getDshPluginModule,
  resetDshModulesForTest,
  setDshAssetContext,
  resetDshAssetContextsForTest,
} from '../dshModuleRegistry';

afterEach(() => {
  resetDshAssetContextsForTest();
  resetDshModulesForTest();
});

describe('require.asset 资产解析（U-assets）', () => {
  it('包内相对引用翻译成宿主资产 URL', () => {
    installDshModuleLoader();
    setDshAssetContext('asset-pkg', {
      installDir: 'D:/plugins/demo',
      baseUrl: 'http://127.0.0.1:14520/api',
    });
    window.__ModuleLoader__!.load({
      id: 'asset-pkg',
      factory: (require) => {
        const typedRequire = require as { asset?: (reference: string) => string };
        return { icon: typedRequire.asset?.('icons/whale@2x.png') };
      },
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('asset-pkg') as { icon?: string };
    expect(exports.icon).toBe(
      'http://127.0.0.1:14520/api/ide/plugin/asset?installDir=D%3A%2Fplugins%2Fdemo&path=icons%2Fwhale%402x.png',
    );
  });

  it('`./` 前缀与反斜杠引用归一后解析', () => {
    installDshModuleLoader();
    setDshAssetContext('norm-pkg', {
      installDir: 'D:/plugins/demo',
      baseUrl: 'http://127.0.0.1:14520/api',
    });
    window.__ModuleLoader__!.load({
      id: 'norm-pkg',
      factory: (require) => {
        const typedRequire = require as { asset?: (reference: string) => string };
        return { font: typedRequire.asset?.('./vendor\\katex\\fonts\\a.woff2') };
      },
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('norm-pkg') as { font?: string };
    expect(exports.font).toContain('path=vendor%2Fkatex%2Ffonts%2Fa.woff2');
  });

  it('官方 plugins/<包>/assets 引用归一到当前包根目录', () => {
    installDshModuleLoader();
    setDshAssetContext('@deepseek-ai/dsh-cua', {
      installDir: 'D:/plugins/dsh-cua',
      baseUrl: 'http://127.0.0.1:14520/api',
    });
    window.__ModuleLoader__!.load({
      id: '@deepseek-ai/dsh-cua',
      factory: (require) => {
        const typedRequire = require as { asset?: (reference: string) => string };
        return { preview: typedRequire.asset?.('plugins/@deepseek-ai/dsh-cua/assets/preview.svg') };
      },
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('@deepseek-ai/dsh-cua') as { preview?: string };
    expect(exports.preview).toContain('path=assets%2Fpreview.svg');
  });

  it('绝对 URL/数据引用不经宿主分发（恒等返回）', () => {
    installDshModuleLoader();
    setDshAssetContext('abs-pkg', {
      installDir: 'D:/plugins/demo',
      baseUrl: 'http://127.0.0.1:14520/api',
    });
    window.__ModuleLoader__!.load({
      id: 'abs-pkg',
      factory: (require) => {
        const typedRequire = require as { asset?: (reference: string) => string };
        return {
          remote: typedRequire.asset?.('https://cdn.example.com/a.png'),
          root: typedRequire.asset?.('/abs/path.png'),
        };
      },
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('abs-pkg') as { remote?: string; root?: string };
    expect(exports.remote).toBe('https://cdn.example.com/a.png');
    expect(exports.root).toBe('/abs/path.png');
  });

  it('未注入上下文时恒等返回（可选能力无害降级）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'no-ctx-pkg',
      factory: (require) => {
        const typedRequire = require as { asset?: (reference: string) => string };
        return { raw: typedRequire.asset?.('icons/a.png') };
      },
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('no-ctx-pkg') as { raw?: string };
    expect(exports.raw).toBe('icons/a.png');
  });
});
