/**
 * HTTP 头值字符集安全工具测试
 *
 * 覆盖真实故障形态：含中文的请求头会让底层 undici 在 `Headers.set` 抛
 * ByteString TypeError，并冒泡成未捕获异常掀翻主进程。
 */
import {
  assertLatin1Headers,
  formatDroppedHeaders,
  isByteStringHeaderError,
  isLatin1HeaderValue,
  sanitizeLatin1Headers,
} from '../httpHeaderSafety';

/** isLatin1HeaderValue：ASCII 与 Latin-1 扩展区应通过，中文与表情应拒绝 */
describe('isLatin1HeaderValue', () => {
  it('接受纯 ASCII', () => {
    expect(isLatin1HeaderValue('Bearer abc-123')).toBe(true);
    expect(isLatin1HeaderValue('')).toBe(true);
  });

  it('接受 Latin-1 扩展区字符（不得误杀）', () => {
    expect(isLatin1HeaderValue('café')).toBe(true);
    expect(isLatin1HeaderValue('naïve')).toBe(true);
  });

  it('拒绝中文', () => {
    expect(isLatin1HeaderValue('未配置')).toBe(false);
    expect(isLatin1HeaderValue('App ID 不能为空')).toBe(false);
  });

  it('拒绝中文出现在中间而非开头', () => {
    expect(isLatin1HeaderValue('prefix中文')).toBe(false);
  });

  it('拒绝代理对（astral 平面）字符', () => {
    expect(isLatin1HeaderValue('\u{1F600}')).toBe(false);
  });
});

/** sanitizeLatin1Headers：剔除非法条目并保留明细 */
describe('sanitizeLatin1Headers', () => {
  it('返回空结果时不产出条目', () => {
    expect(sanitizeLatin1Headers(undefined).headers).toEqual({});
  });

  it('保留全部合法头', () => {
    const r = sanitizeLatin1Headers({ 'Content-Type': 'application/json', 'X-App': 'desktop' });
    expect(r.headers).toEqual({ 'Content-Type': 'application/json', 'X-App': 'desktop' });
    expect(r.dropped).toEqual([]);
  });

  it('剔除含中文值的条目并保留其余', () => {
    const r = sanitizeLatin1Headers({ 'X-Bad': '未设置', 'X-Ok': 'ok-value' });
    expect(r.headers).toEqual({ 'X-Ok': 'ok-value' });
    expect(r.dropped).toEqual([{ name: 'X-Bad', value: '未设置' }]);
  });

  it('剔除含中文的头名', () => {
    const r = sanitizeLatin1Headers({ 'X-中文': 'value' });
    expect(r.headers).toEqual({});
    expect(r.dropped).toHaveLength(1);
  });

  it('支持 Headers 实例输入', () => {
    // info 说明：无法用非 Latin-1 值构造 Headers——构造本身就会抛 ByteString
    // info TypeError，这正是本模块要防的故障；此处只验证合法 Headers 可被解析
    // info Headers 会把头名规范化为小写，故按小写断言
    const r = sanitizeLatin1Headers(new Headers({ 'X-Ok': 'ok', 'X-Two': 'two' }));
    expect(r.headers['x-ok']).toBe('ok');
    expect(r.headers['x-two']).toBe('two');
    expect(r.dropped).toEqual([]);
  });

  it('支持二元数组形态输入', () => {
    const r = sanitizeLatin1Headers([
      ['X-Ok', 'ok'],
      ['X-Bad', '未设置'],
    ]);
    expect(r.headers['X-Ok']).toBe('ok');
    expect(r.dropped).toHaveLength(1);
  });
});

/** assertLatin1Headers：合法时静默通过，非法时抛可捕获的普通 Error */
describe('assertLatin1Headers', () => {
  it('合法请求头不抛错', () => {
    expect(() => assertLatin1Headers({ 'X-Ok': 'ok' }, 'ctx')).not.toThrow();
  });

  it('非法请求头抛出普通 Error（可被业务层捕获）', () => {
    expect(() => assertLatin1Headers({ 'X-Bad': '未设置' }, 'QQ 凭据非法')).toThrow('QQ 凭据非法');
  });

  it('抛出的是 Error 而非 TypeError，保证不会被误判为 ByteString 崩溃', () => {
    try {
      assertLatin1Headers({ 'X-Bad': '未设置' }, 'ctx');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect(isByteStringHeaderError(e)).toBe(false);
    }
  });
});

/** formatDroppedHeaders：日志文本 */
describe('formatDroppedHeaders', () => {
  it('输出可读的键值对', () => {
    expect(formatDroppedHeaders([{ name: 'X-Bad', value: '未设置' }])).toContain('X-Bad=');
  });

  it('空列表输出空串', () => {
    expect(formatDroppedHeaders([])).toBe('');
  });
});

/** isByteStringHeaderError：识别底层 ByteString 崩溃 */
describe('isByteStringHeaderError', () => {
  it('识别真实的 ByteString TypeError', () => {
    const err = new TypeError(
      'Cannot convert argument to a ByteString because the character at index 0 has a value of 26426 which is greater than 255.',
    );
    expect(isByteStringHeaderError(err)).toBe(true);
  });

  it('不把普通 TypeError 误判为 ByteString 崩溃', () => {
    expect(isByteStringHeaderError(new TypeError('x is not a function'))).toBe(false);
  });

  it('不把普通 Error 误判为 ByteString 崩溃', () => {
    expect(isByteStringHeaderError(new Error('Cannot convert argument to a ByteString'))).toBe(false);
  });

  it('非异常输入返回 false', () => {
    expect(isByteStringHeaderError('ByteString')).toBe(false);
    expect(isByteStringHeaderError(undefined)).toBe(false);
  });
});
