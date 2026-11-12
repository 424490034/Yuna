/**
 * @jest-environment node
 */
// info Cookie / StorageState 映射测试：序列化与反序列化往返、Cookie 设置参数构造

import {
  buildBrowserStorageState,
  buildCookieSetDetails,
  mapBrowserCookies,
  mapBrowserCookie,
  parseBrowserStorageState,
  serializeBrowserStorageState,
} from '../browserCookieStore';

describe('browserCookieStore', () => {
  it('Electron Cookie 映射为 Playwright 形状', () => {
    expect(
      mapBrowserCookie({
        name: 'sid',
        value: 'abc',
        domain: '.example.com',
        path: '/',
        expirationDate: 1_700_000_000,
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
      }),
    ).toEqual({
      name: 'sid',
      value: 'abc',
      domain: '.example.com',
      path: '/',
      expires: 1_700_000_000,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    });
  });

  it('会话 Cookie 的 expires 归一为 -1', () => {
    expect(
      mapBrowserCookie({ name: 'tmp', value: '1', session: true }),
    ).toMatchObject({ expires: -1, path: '/' });
  });

  it('批量映射保持顺序', () => {
    const mapped = mapBrowserCookies([
      { name: 'a', value: '1' },
      { name: 'b', value: '2' },
    ]);
    expect(mapped.map((cookie) => cookie.name)).toEqual(['a', 'b']);
  });

  it('无 url 时按 domain 构造设置参数', () => {
    expect(
      buildCookieSetDetails(
        {
          name: 'sid',
          value: 'abc',
          domain: '.example.com',
          path: '/app',
          secure: true,
          httpOnly: true,
          expirationDate: 1_700_000_000,
          sameSite: 'Lax',
        },
        'https://fallback.test/',
      ),
    ).toEqual({
      url: 'https://example.com/app',
      name: 'sid',
      value: 'abc',
      domain: '.example.com',
      path: '/app',
      secure: true,
      httpOnly: true,
      expirationDate: 1_700_000_000,
      sameSite: 'lax',
    });
  });

  it('无 domain 时回退当前页面 URL', () => {
    expect(
      buildCookieSetDetails(
        { name: 'a', value: 'b', sameSite: 'None' },
        'https://example.com/page',
      ),
    ).toMatchObject({
      url: 'https://example.com/page',
      sameSite: 'no_restriction',
    });
  });

  it('StorageState 序列化/反序列化往返一致', () => {
    const state = buildBrowserStorageState(
      [
        {
          name: 'sid',
          value: 'abc',
          domain: 'example.com',
          path: '/',
          expires: 1_700_000_000,
          httpOnly: false,
          secure: true,
          sameSite: 'Lax',
        },
      ],
      [
        {
          origin: 'https://example.com',
          localStorage: [{ name: 'token', value: 'xyz' }],
        },
      ],
    );
    const raw = serializeBrowserStorageState(state);
    expect(parseBrowserStorageState(raw)).toEqual(state);
  });

  it('非法 JSON 与缺字段时给出可读错误', () => {
    expect(() => parseBrowserStorageState('{')).toThrow(
      'storage-state-invalid: file is not valid JSON',
    );
    expect(() => parseBrowserStorageState('{"cookies":[]}')).toThrow(
      'storage-state-invalid: cookies and origins are required arrays',
    );
  });
});
