/**
 * @jest-environment node
 */
/** 插件页面相对 API 路径改写用例：仅映射页面挂载前缀后的 api 首段，不接管宿主根级 /api。 */
import { rewriteCordisPluginPageApiPath } from '../cordisConnectionRoutes';

describe('rewriteCordisPluginPageApiPath', () => {
  it('页面相对 api/<plugin>/... 映射到 /plugin-api/api/<plugin>/...', () => {
    expect(rewriteCordisPluginPageApiPath('/packages/ide/api/dsh-context/version')).toBe(
      '/plugin-api/api/dsh-context/version',
    );
    expect(rewriteCordisPluginPageApiPath('/packages/ide/api/dsh-context/overview')).toBe(
      '/plugin-api/api/dsh-context/overview',
    );
    expect(rewriteCordisPluginPageApiPath('/packages/ide/ide.html/api/dsh-context/fleet')).toBe(
      '/plugin-api/api/dsh-context/fleet',
    );
  });

  it('宿主根级 /api 与其他页面路径保持原样', () => {
    expect(rewriteCordisPluginPageApiPath('/api/ide/plugin/combo')).toBeNull();
    expect(rewriteCordisPluginPageApiPath('/api/dsh-context/version')).toBeNull();
    expect(rewriteCordisPluginPageApiPath('/packages/ide/ide.html')).toBeNull();
    expect(rewriteCordisPluginPageApiPath('/packages/ide/plugins/dsh-pet/client.js')).toBeNull();
    expect(rewriteCordisPluginPageApiPath('/packages/ide/api-other/x')).toBeNull();
    expect(rewriteCordisPluginPageApiPath('/plugin-api/api/dsh-context/version')).toBeNull();
  });
});
