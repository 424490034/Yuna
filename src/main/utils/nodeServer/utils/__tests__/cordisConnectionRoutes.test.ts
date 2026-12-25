/**
 * @jest-environment node
 */
/** 插件页面相对 API 路径改写用例：仅映射页面挂载前缀后的 api 首段，不接管宿主根级 /api。 */
import type { Request } from 'express';
import { readPluginRequestBody, rewriteCordisPluginPageApiPath } from '../cordisConnectionRoutes';

/** 构造最小请求桩：可控流分片、已解析 body 与 content-type */
function fakeRequest(chunks: readonly Buffer[], body: unknown, contentType: string): Request {
  return {
    body,
    headers: contentType ? { 'content-type': contentType } : {},
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) {
        yield chunk;
      }
    },
  } as unknown as Request;
}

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

  it('已消费 JSON 流时从 req.body 重建字节；未消费流原样读取', async () => {
    const consumed = fakeRequest([], { range: '30d' }, 'application/json');
    await expect(readPluginRequestBody(consumed)).resolves.toEqual(Buffer.from('{"range":"30d"}'));
    const raw = fakeRequest([Buffer.from('{"a":1}')], {}, 'application/json');
    await expect(readPluginRequestBody(raw)).resolves.toEqual(Buffer.from('{"a":1}'));
    const empty = fakeRequest([], undefined, 'application/json');
    await expect(readPluginRequestBody(empty)).resolves.toHaveLength(0);
    const form = fakeRequest([], { foo: 'bar', multi: ['a', 'b'] }, 'application/x-www-form-urlencoded');
    await expect(readPluginRequestBody(form)).resolves.toEqual(Buffer.from('foo=bar&multi=a&multi=b'));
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
