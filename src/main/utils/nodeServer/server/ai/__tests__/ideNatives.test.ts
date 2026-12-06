/**
 * ide-natives 原生 diff/token 路由测试：枚举值与处理器键统一使用 ide-natives 命名。
 */

import { NodeIPCServerUrl } from '../../../consts/router';
import ideNativesHandlers from '../ideNatives';

describe('ide-natives 路由', () => {
  it('枚举值指向 /ai/ide-natives/*', () => {
    expect(NodeIPCServerUrl.IdeNativesDiffLines).toBe('/ai/ide-natives/diff/lines');
    expect(NodeIPCServerUrl.IdeNativesDiffWords).toBe('/ai/ide-natives/diff/words');
    expect(NodeIPCServerUrl.IdeNativesDiffLineRuns).toBe('/ai/ide-natives/diff/line-runs');
    expect(NodeIPCServerUrl.IdeNativesDiffLineRunsWithin).toBe('/ai/ide-natives/diff/line-runs-within');
    expect(NodeIPCServerUrl.IdeNativesCountTokens).toBe('/ai/ide-natives/count-tokens');
  });

  it('处理器按新枚举键注册', () => {
    expect(ideNativesHandlers).toHaveProperty(NodeIPCServerUrl.IdeNativesDiffLines);
    expect(ideNativesHandlers).toHaveProperty(NodeIPCServerUrl.IdeNativesDiffWords);
    expect(ideNativesHandlers).toHaveProperty(NodeIPCServerUrl.IdeNativesDiffLineRuns);
    expect(ideNativesHandlers).toHaveProperty(NodeIPCServerUrl.IdeNativesDiffLineRunsWithin);
    expect(ideNativesHandlers).toHaveProperty(NodeIPCServerUrl.IdeNativesCountTokens);
  });
});
