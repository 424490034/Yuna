// info localEmbeddingLimits 单元测试
// info 覆盖常量值契约

import {
  LOCAL_EMBEDDING_MAX_INPUT_TOKENS,
  LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS,
} from '../localEmbeddingLimits';

// info 测试组:常量值
describe('localEmbeddingLimits - 常量值', () => {
  // info 测试用例:LOCAL_EMBEDDING_MAX_INPUT_TOKENS 等于 1024
  it('LOCAL_EMBEDDING_MAX_INPUT_TOKENS 等于 1024', () => {
    // info 断言常量值
    expect(LOCAL_EMBEDDING_MAX_INPUT_TOKENS).toBe(1024);
  });

  // info 测试用例:LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS 等于 200
  it('LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS 等于 200', () => {
    // info 断言常量值
    expect(LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS).toBe(200);
  });

  // info 测试用例:常量类型为 number
  it('两个常量均为 number 类型', () => {
    // info 断言类型
    expect(typeof LOCAL_EMBEDDING_MAX_INPUT_TOKENS).toBe('number');
    expect(typeof LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS).toBe('number');
  });

  // info 测试用例:重叠小于输入(避免重叠过大失去分块意义)
  it('MAX_OVERLAP_TOKENS 小于 MAX_INPUT_TOKENS', () => {
    // info 断言重叠 token 不超过单次输入 token
    expect(LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS).toBeLessThan(
      LOCAL_EMBEDDING_MAX_INPUT_TOKENS,
    );
  });

  // info 测试用例:常量为正整数
  it('两个常量均为正整数', () => {
    // info 断言大于 0 且为整数
    expect(LOCAL_EMBEDDING_MAX_INPUT_TOKENS).toBeGreaterThan(0);
    expect(Number.isInteger(LOCAL_EMBEDDING_MAX_INPUT_TOKENS)).toBe(true);
    expect(LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS).toBeGreaterThan(0);
    expect(Number.isInteger(LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS)).toBe(true);
  });
});
