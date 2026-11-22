/**
 * Provider 钩子单测：安装 / 读取 / 空钩子恢复内置实现
 */
import {
  getOmpProviderHooks,
  resetOmpProviderHooksForTesting,
  setOmpProviderHooks,
} from '../providerHooks';

afterEach(() => resetOmpProviderHooksForTesting());

describe('OMP Provider 钩子', () => {
  it('安装流式钩子后可按 provider 读取', () => {
    const stream = () => 'stream-result';
    setOmpProviderHooks('modal', { stream });
    expect(getOmpProviderHooks('modal')?.stream).toBe(stream);
  });

  it('空钩子或 undefined 恢复内置实现', () => {
    setOmpProviderHooks('modal', { stream: () => 'x' });
    setOmpProviderHooks('modal', {});
    expect(getOmpProviderHooks('modal')).toBeUndefined();

    setOmpProviderHooks('modal', { stream: () => 'x' });
    setOmpProviderHooks('modal', undefined);
    expect(getOmpProviderHooks('modal')).toBeUndefined();
  });

  it('空 provider id 被忽略', () => {
    setOmpProviderHooks('   ', { stream: () => 'x' });
    expect(getOmpProviderHooks('   ')).toBeUndefined();
  });
});
