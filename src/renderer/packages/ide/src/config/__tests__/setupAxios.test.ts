/**
 * setupAxios.test — 全局响应拦截器 500 文案解析
 * 覆盖：响应体 message 优先 / error 次之 / statusText 兜底 / 全缺中文兜底
 */
import { pickServerErrorMessage } from '../setupAxios';

/** 构造最小化的 500 响应异常替身 */
function makeError(response: {
  data?: unknown;
  statusText?: string;
}): unknown {
  return { response: { status: 500, ...response } };
}

describe('pickServerErrorMessage HTTP 500 文案解析', () => {
  it('响应体 message 优先于 error 与 statusText', () => {
    const error = makeError({
      data: { message: '后端引导文案', error: '响应体 error 文案' },
      statusText: 'Internal Server Error',
    });
    expect(pickServerErrorMessage(error)).toBe('后端引导文案');
  });

  it('响应体 message 缺失时取 error', () => {
    const error = makeError({
      data: { error: '响应体 error 文案' },
      statusText: 'Internal Server Error',
    });
    expect(pickServerErrorMessage(error)).toBe('响应体 error 文案');
  });

  it('响应体 message 为空白或非字符串时忽略并取 error', () => {
    const error = makeError({
      data: { message: '   ', error: '可用文案' },
    });
    expect(pickServerErrorMessage(error)).toBe('可用文案');
  });

  it('响应体无非空字符串文案时回退 statusText', () => {
    const error = makeError({
      data: { message: { nested: true } },
      statusText: 'Internal Server Error',
    });
    expect(pickServerErrorMessage(error)).toBe('Internal Server Error');
  });

  it('响应体与 statusText 均缺失时回退中文兜底文案', () => {
    expect(pickServerErrorMessage(makeError({ data: {} }))).toBe('服务器错误');
    expect(
      pickServerErrorMessage(makeError({ data: null, statusText: '  ' })),
    ).toBe('服务器错误');
    expect(pickServerErrorMessage(undefined)).toBe('服务器错误');
    expect(pickServerErrorMessage({ response: {} })).toBe('服务器错误');
  });
});
