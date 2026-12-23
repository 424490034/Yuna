/**
 * 网页搜索配置字段测试 — 检索超时保留与夹取
 */
import { buildWebSearchDrawerValues, mergeWebSearchStoreConfig } from '../../../../../../../../agent-chat/src/components/settings/tools/builtinToolsWebSearch';

describe('builtinToolsWebSearch 检索超时', () => {
  it('抽屉初始值保留已配置超时', () => {
    expect(buildWebSearchDrawerValues([], undefined, 45).timeoutSeconds).toBe(45);
  });

  it('缺失超时回退 60 秒', () => {
    expect(buildWebSearchDrawerValues([], undefined, undefined).timeoutSeconds).toBe(60);
  });

  it('保存时保留并夹取超时到 1~300', () => {
    expect(mergeWebSearchStoreConfig(undefined, { timeoutSeconds: 5 }).timeoutSeconds).toBe(5);
    expect(mergeWebSearchStoreConfig(undefined, { timeoutSeconds: 9999 }).timeoutSeconds).toBe(300);
    expect(mergeWebSearchStoreConfig(undefined, {}).timeoutSeconds).toBe(60);
  });
});
