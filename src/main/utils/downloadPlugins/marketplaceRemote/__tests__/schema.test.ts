/**
 * @jest-environment node
 */
import { parseMarketplaceIndex, resolveListing } from '../schema';

/** 构造 v2 索引 */
const createV2Index = () => ({
  version: 2,
  generatedAt: '2026-08-02T00:00:00.000Z',
  plugins: [
    {
      id: 'example.archive-unpacker',
      listing: {
        defaultLocale: 'en-US',
        localizations: {
          'en-US': {
            name: 'Archive Unpacker',
            description: 'Unpacks finished downloads.',
            features: ['zip', '7z'],
            keywords: ['archive'],
          },
          'zh-CN': {
            name: '压缩包解压器',
            features: ['支持 zip'],
          },
        },
      },
      version: '2.1.0',
      author: { name: 'Example Dev', url: 'https://example.dev' },
      origin: 'community',
      categories: ['post-action'],
      engines: { yuna: '>=2.0.0 <3.0.0' },
      permissions: ['log'],
      hostPermissions: ['https://*.example.com/files/*'],
      package: {
        url: 'https://cdn.example.com/archive.zip',
        sha256: 'a'.repeat(64),
        size: 1024,
        signature: 'c2ln',
      },
      repository: 'https://github.com/example/archive',
      homepage: 'https://example.dev/archive',
      icon: 'https://cdn.example.com/icon.png',
      screenshots: ['https://cdn.example.com/shot.png'],
      updatedAt: '2026-07-08',
      featured: true,
      signerKeyId: 'publisher-key',
      futureField: { any: 'value' },
    },
  ],
});

describe('parseMarketplaceIndex', () => {
  it('解析 v1 索引并保留旧字段', () => {
    const index = parseMarketplaceIndex({
      schemaVersion: 1,
      sequence: 3,
      plugins: [
        {
          id: 'legacy.plugin',
          name: '旧插件',
          version: '1.0.0',
          description: '旧索引',
          author: 'Yuna',
          tags: ['beforeCreate'],
          homepage: 'https://example.com/legacy',
          package: {
            url: 'https://cdn.example.com/legacy.zip',
            sha256: 'b'.repeat(64),
            size: 10,
          },
          channel: 'stable',
        },
      ],
    });

    expect(index.schemaVersion).toBe(1);
    expect(index.sequence).toBe(3);
    expect(index.plugins[0]).toMatchObject({
      id: 'legacy.plugin',
      author: 'Yuna',
      tags: ['beforeCreate'],
      channel: 'stable',
    });
  });

  it('解析 v2 索引并归一化字段', () => {
    const index = parseMarketplaceIndex(createV2Index());
    const entry = index.plugins[0];

    expect(index.schemaVersion).toBe(2);
    expect(index.generatedAt).toBe('2026-08-02T00:00:00.000Z');
    expect(entry.name).toBe('Archive Unpacker');
    expect(entry.description).toBe('Unpacks finished downloads.');
    expect(entry.author).toBe('Example Dev');
    expect(entry.authorUrl).toBe('https://example.dev');
    expect(entry.tags).toEqual(['archive']);
    expect(entry.engines).toEqual({ yuna: '>=2.0.0 <3.0.0' });
    expect(entry.hostPermissions).toEqual([
      'https://*.example.com/files/*',
    ]);
    expect(entry.categories).toEqual(['post-action']);
    expect(entry.origin).toBe('community');
    expect(entry.featured).toBe(true);
    expect(entry.signerKeyId).toBe('publisher-key');
    expect(entry.package?.signature).toBe('c2ln');
  });

  it('v2 缺少可选字段时仍可解析', () => {
    const index = parseMarketplaceIndex({
      version: 2,
      plugins: [
        {
          id: 'example.minimal',
          listing: {
            defaultLocale: 'en-US',
            localizations: {
              'en-US': { name: 'Minimal', description: 'Small.' },
            },
          },
          version: '0.1.0',
          author: { name: 'Example Dev' },
        },
      ],
    });
    const entry = index.plugins[0];

    expect(entry.origin).toBe('community');
    expect(entry.channel).toBe('stable');
    expect(entry.package).toBeUndefined();
    expect(entry.tags).toEqual([]);
    expect(entry.hostPermissions).toBeUndefined();
    expect(entry.engines).toBeUndefined();
  });

  it('拒绝非 Yuna 引擎字段与混合引擎字段', () => {
    const createIndex = (engines: Record<string, unknown>) => ({
      version: 2,
      plugins: [
        {
          id: 'example.engine',
          listing: {
            defaultLocale: 'en-US',
            localizations: {
              'en-US': { name: 'Engine', description: 'Engine test.' },
            },
          },
          version: '1.0.0',
          author: { name: 'Example Dev' },
          engines,
        },
      ],
    });
    expect(() =>
      parseMarketplaceIndex(createIndex({ host: '^2.0.0' })),
    ).toThrow('仅支持 Yuna 自有生态');
    expect(() =>
      parseMarketplaceIndex(
        createIndex({ yuna: '^2.0.0', host: '^2.0.0' }),
      ),
    ).toThrow('仅支持 Yuna 自有生态');
    expect(() => parseMarketplaceIndex(createIndex({}))).toThrow(
      '必须声明 yuna',
    );
  });

  it('v2 默认语言缺少名称或描述时拒绝', () => {
    expect(() =>
      parseMarketplaceIndex({
        version: 2,
        plugins: [
          {
            id: 'example.broken',
            listing: {
              defaultLocale: 'en-US',
              localizations: { 'en-US': { name: 'Broken' } },
            },
            version: '1.0.0',
            author: { name: 'Example Dev' },
          },
        ],
      }),
    ).toThrow('默认语言缺少名称或描述');
  });

  it('拒绝不支持的索引版本与重复标识', () => {
    expect(() => parseMarketplaceIndex({ version: 3, plugins: [] })).toThrow(
      '版本不受支持',
    );
    const v2 = createV2Index();
    expect(() =>
      parseMarketplaceIndex({
        version: 2,
        plugins: [v2.plugins[0], v2.plugins[0]],
      }),
    ).toThrow('重复插件');
  });

  it('按语言解析市场文案', () => {
    const entry = parseMarketplaceIndex(createV2Index()).plugins[0];
    expect(entry.listing).toBeDefined();
    const zh = resolveListing(entry.listing!, 'zh-CN');
    expect(zh.name).toBe('压缩包解压器');
    expect(zh.description).toBe('Unpacks finished downloads.');
    expect(zh.features).toEqual(['支持 zip']);
    const fallback = resolveListing(entry.listing!, 'fr-FR');
    expect(fallback.name).toBe('Archive Unpacker');
  });
});
