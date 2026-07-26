/**
 * @jest-environment node
 */
// info imageTransportRegistry 单元测试
// info 覆盖注册、解析、清空、未注册 provider 等场景

import {
  clearImageTransportResolvers,
  registerImageTransportResolver,
  resolveImageTransport,
} from '../imageTransportRegistry';
import type { ImageGenerationTransport } from '../imageGenerationModel';

// info 构建测试用 transport
function makeTransport(): ImageGenerationTransport {
  return {
    submit: jest.fn().mockResolvedValue({ taskId: 't-1' }),
    poll: jest.fn().mockResolvedValue(['https://img/1.png']),
  };
}

// info 测试套件
describe('imageTransportRegistry', () => {
  // info 每个用例前后清空，避免相互影响
  beforeEach(() => {
    clearImageTransportResolvers();
  });
  afterEach(() => {
    clearImageTransportResolvers();
  });

  // info 未注册 provider 返回 null
  it('未注册 provider 返回 null', () => {
    expect(resolveImageTransport('unknown', 'm', {})).toBeNull();
  });

  // info 注册后能正确解析
  it('注册后能正确解析', () => {
    const t = makeTransport();
    registerImageTransportResolver('ppio', () => t);

    expect(resolveImageTransport('ppio', 'm', {})).toBe(t);
  });

  // info resolver 接收 modelId 与 providerSettings
  it('resolver 接收 modelId 与 providerSettings', () => {
    const resolver = jest.fn().mockReturnValue(makeTransport());
    registerImageTransportResolver('dashscope', resolver);

    resolveImageTransport('dashscope', 'kolors', { apiKey: 'k' });

    expect(resolver).toHaveBeenCalledWith('kolors', { apiKey: 'k' });
  });

  // info resolver 返回 null 时透传 null（vendor 拒绝特定 model）
  it('resolver 返回 null 时透传 null', () => {
    registerImageTransportResolver('dmxapi', () => null);

    expect(resolveImageTransport('dmxapi', 'non-bespoke', {})).toBeNull();
  });

  // info 重复注册覆盖旧值
  it('重复注册覆盖旧值', () => {
    const t1 = makeTransport();
    const t2 = makeTransport();
    registerImageTransportResolver('a', () => t1);
    registerImageTransportResolver('a', () => t2);

    expect(resolveImageTransport('a', 'm', {})).toBe(t2);
  });

  // info clearImageTransportResolvers 清空所有 resolver
  it('clearImageTransportResolvers 清空所有 resolver', () => {
    registerImageTransportResolver('a', () => makeTransport());
    clearImageTransportResolvers();

    expect(resolveImageTransport('a', 'm', {})).toBeNull();
  });
});
