/**
 * @jest-environment node
 */
// info 侧调用用量错误字段归一化测试：成功无字段 / 失败保留 message+status+code / 超长截断
import {
  buildUsageErrorFields,
  USAGE_ERROR_CODE_MAX_CHARS,
  USAGE_ERROR_MESSAGE_MAX_CHARS,
} from '../usageErrorCore';

describe('侧调用用量错误字段归一化', () => {
  it('成功（无错误）不产生错误字段', () => {
    // info 缺省错误不污染成功事件的既有形状
    expect(buildUsageErrorFields(undefined)).toBeUndefined();
    expect(buildUsageErrorFields(null)).toBeUndefined();
    // info 空消息视为无信息，不写入错误字段
    expect(buildUsageErrorFields(new Error(''))).toBeUndefined();
  });

  it('失败保留错误消息、状态码与错误码', () => {
    const error = Object.assign(new Error('rate limited'), {
      status: 429,
      code: 'rate_limit_exceeded',
    });
    expect(buildUsageErrorFields(error)).toEqual({
      errorMessage: 'rate limited',
      errorStatus: 429,
      errorCode: 'rate_limit_exceeded',
    });
  });

  it('兼容非 Error 抛值与 statusCode/数字错误码', () => {
    expect(
      buildUsageErrorFields({ message: 'boom', statusCode: 500, code: 42 }),
    ).toEqual({
      errorMessage: 'boom',
      errorStatus: 500,
      errorCode: '42',
    });
    // info 字符串抛值只保留消息
    expect(buildUsageErrorFields('plain failure')).toEqual({
      errorMessage: 'plain failure',
    });
  });

  it('超长错误消息与错误码截断到上限', () => {
    const longMessage = 'x'.repeat(USAGE_ERROR_MESSAGE_MAX_CHARS + 50);
    const longCode = 'c'.repeat(USAGE_ERROR_CODE_MAX_CHARS + 10);
    const fields = buildUsageErrorFields(
      Object.assign(new Error(longMessage), { code: longCode }),
    );
    // info 截断后长度 = 上限 + 省略号
    expect(fields?.errorMessage).toHaveLength(
      USAGE_ERROR_MESSAGE_MAX_CHARS + 1,
    );
    expect(fields?.errorMessage.endsWith('…')).toBe(true);
    expect(fields?.errorCode).toHaveLength(USAGE_ERROR_CODE_MAX_CHARS + 1);
    expect(fields?.errorCode?.endsWith('…')).toBe(true);
  });
});
