/**
 * @jest-environment node
 */
/**
 * pluginClientAssetCore 用例：media type 白名单、路径归一、响应头、引用 URL。
 */
import {
  PACKAGE_ASSET_MEDIA_TYPES,
  buildPluginAssetReferenceUrl,
  buildPluginAssetResponseHeaders,
  normalizeAssetRequestPath,
  packageAssetMediaType,
} from '../pluginClientAssetCore';

describe('packageAssetMediaType', () => {
  it('9 种官方白名单扩展名逐一对齐', () => {
    expect(packageAssetMediaType('icons/whale@2x.png')).toBe('image/png');
    expect(packageAssetMediaType('logo.SVG')).toBe('image/svg+xml');
    expect(packageAssetMediaType('a/b/font.KaTeX.woff2')).toBe('font/woff2');
    expect(packageAssetMediaType('x.jpeg')).toBe('image/jpeg');
    expect(packageAssetMediaType('x.webp')).toBe('image/webp');
    expect(packageAssetMediaType('x.woff')).toBe('font/woff');
    expect(packageAssetMimeTypeOf('x.ttf')).toBe('font/ttf');
    expect(packageAssetMimeTypeOf('x.otf')).toBe('font/otf');
    // info 白名单总规模与官方一致
    expect(PACKAGE_ASSET_MEDIA_TYPES.size).toBe(9);
  });

  it('未命中白名单与无扩展名返回 undefined（官方同构 404 面）', () => {
    expect(packageAssetMediaType('script.js')).toBeUndefined();
    expect(packageAssetMediaType('config.json')).toBeUndefined();
    expect(packageAssetMediaType('README')).toBeUndefined();
    expect(packageAssetMediaType('noext.')).toBeUndefined();
  });
});

/** ttf/otf 独立断言辅助（保持 describe 结构清晰） */
function packageAssetMimeTypeOf(path: string): string | undefined {
  return packageAssetMediaType(path);
}

describe('normalizeAssetRequestPath', () => {
  it('百分号解码 + 反斜杠归一 + 去空段', () => {
    expect(normalizeAssetRequestPath('icons%2Fwhale%402x.png')).toBe('icons/whale@2x.png');
    expect(normalizeAssetRequestPath('vendor\\katex\\fonts\\a.woff2')).toBe(
      'vendor/katex/fonts/a.woff2',
    );
    expect(normalizeAssetRequestPath('a//b.png')).toBe('a/b.png');
  });

  it('越级与绝对路径拒绝', () => {
    expect(normalizeAssetRequestPath('../secret.txt')).toBeNull();
    expect(normalizeAssetRequestPath('a/../../b.png')).toBeNull();
    expect(normalizeAssetRequestPath('/etc/passwd')).toBeNull();
    expect(normalizeAssetRequestPath('C:/win.png')).toBeNull();
    expect(normalizeAssetRequestPath('%2e%2e%2fx.png')).toBeNull();
    expect(normalizeAssetRequestPath('')).toBeNull();
  });
});

describe('buildPluginAssetResponseHeaders', () => {
  it('nosniff + etag + SVG 专属 CSP（官方 assetResponse 同构）', () => {
    const svg = buildPluginAssetResponseHeaders('image/svg+xml', 'icons/a.svg');
    expect(svg['x-content-type-options']).toBe('nosniff');
    expect(svg.etag).toBe('"icons/a.svg"');
    expect(svg['content-security-policy']).toBe("script-src 'none'");
    const png = buildPluginAssetResponseHeaders('image/png', 'a.png');
    expect(png['content-security-policy']).toBeUndefined();
    expect(png['content-type']).toBe('image/png');
  });

  it('提供内容戳时 etag 按内容生成且 no-cache 协商', () => {
    const first = buildPluginAssetResponseHeaders('image/png', 'icons/a.png', '1000:2048');
    const second = buildPluginAssetResponseHeaders('image/png', 'icons/a.png', '1000:2048');
    const changed = buildPluginAssetResponseHeaders('image/png', 'icons/a.png', '2000:2048');
    expect(first.etag).toMatch(/^"[0-9a-f]+"$/);
    expect(first.etag).toBe(second.etag);
    expect(first.etag).not.toBe(changed.etag);
    expect(first['cache-control']).toBe('no-cache');
  });
});

describe('buildPluginAssetReferenceUrl', () => {
  it('拼装宿主资产分发 URL', () => {
    const url = buildPluginAssetReferenceUrl({
      baseUrl: 'http://127.0.0.1:14520/api/',
      installDir: 'D:/plugins/demo',
      assetPath: 'icons/a.png',
    });
    expect(url).toBe('http://127.0.0.1:14520/api/ide/plugin/asset?installDir=D%3A%2Fplugins%2Fdemo&path=icons%2Fa.png');
  });

  it('非法基址或空参数返回 null', () => {
    expect(
      buildPluginAssetReferenceUrl({ baseUrl: 'file:///x', installDir: 'd', assetPath: 'a.png' }),
    ).toBeNull();
    expect(
      buildPluginAssetReferenceUrl({ baseUrl: 'http://127.0.0.1:1', installDir: ' ', assetPath: 'a.png' }),
    ).toBeNull();
  });
});
