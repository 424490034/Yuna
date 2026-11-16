/**
 * @jest-environment node
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { TrustedPluginKey } from '../../external/signature';
import {
  DEFAULT_MARKETPLACE_TTL_MS,
  MarketplaceIndexClient,
} from '../indexClient';
import { MAX_MARKETPLACE_INDEX_BYTES } from '../indexRequest';
import { publicResolveHost } from './helpers/fakeDns';

/** 生成测试密钥 */
const createKeyPair = (): {
  keyId: string;
  publicKey: string;
  privateKey: string;
} => {
  const pair = generateKeyPairSync('ed25519');
  return {
    keyId: 'market-key',
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: pair.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  };
};

/** 创建签名文件 */
const createSignature = (keyId: string, privateKey: string, raw: string) => ({
  version: 1,
  algorithm: 'ed25519',
  keyId,
  signature: sign(null, Buffer.from(raw), privateKey).toString('base64'),
});

/** 创建合法索引 */
const createIndex = () => ({
  schemaVersion: 1,
  plugins: [
    {
      id: 'yuna.remote-test',
      name: '远程测试插件',
      version: '1.0.0',
      description: '远程市场测试',
      author: 'Yuna',
      tags: ['beforeCreate'],
      package: {
        url: 'https://cdn.example.com/plugin.zip',
        sha256: 'a'.repeat(64),
        size: 128,
      },
      channel: 'stable',
    },
  ],
});

/** 写入市场源 */
const writeSource = async (baseDir: string): Promise<void> => {
  await fsp.mkdir(baseDir, { recursive: true });
  await fsp.writeFile(
    path.join(baseDir, 'marketplace-source.json'),
    JSON.stringify({
      url: 'https://registry.example.com/index.json',
      channel: 'stable',
    }),
    'utf8',
  );
};

describe('MarketplaceIndexClient', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-remote-index-'));
  });

  afterEach(async () => {
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  it('未配置市场源时返回 unconfigured 且不发起请求', async () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      allowUnsignedIndex: true,
    });

    const state = await client.load();

    expect(state.status).toBe('unconfigured');
    expect(state.source).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('命中 ETag 时复用 last-good 缓存', async () => {
    await writeSource(tempRoot);
    let now = 1_000;
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(createIndex()), {
          status: 200,
          headers: { etag: '"index-v1"' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 304 })) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      allowUnsignedIndex: true,
      now: () => now,
    });

    const first = await client.load();
    expect(first.status).toBe('ready');
    expect(first.index?.plugins).toHaveLength(1);
    expect(first.cached).toBe(false);

    now += DEFAULT_MARKETPLACE_TTL_MS + 1;
    const second = await client.load();
    expect(second.status).toBe('ready');
    expect(second.cached).toBe(true);
    expect(second.index?.plugins[0].id).toBe('yuna.remote-test');

    const calls = (fetchImpl as unknown as jest.Mock).mock.calls;
    const init = calls[1][1] as RequestInit;
    expect(calls[1][0]).toBe('https://registry.example.com/index.json');
    expect(init.headers).toMatchObject({ 'if-none-match': '"index-v1"' });
    await expect(
      fsp.access(path.join(tempRoot, 'marketplace-cache.json')),
    ).resolves.toBeUndefined();
  });

  it('请求超时返回 timeout 错误', async () => {
    await writeSource(tempRoot);
    const fetchImpl = jest.fn(
      () => new Promise<Response>(() => undefined),
    ) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      allowUnsignedIndex: true,
      timeoutMs: 20,
    });

    const state = await client.refresh();

    expect(state.status).toBe('error');
    expect(state.error?.code).toBe('timeout');
  });

  it('索引超限时保留 last-good 并标记 stale', async () => {
    await writeSource(tempRoot);
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(createIndex()), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response('x'.repeat(MAX_MARKETPLACE_INDEX_BYTES + 1), {
          status: 200,
        }),
      ) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      allowUnsignedIndex: true,
      ttlMs: 0,
    });

    await client.load();
    const state = await client.load();

    expect(state.status).toBe('stale');
    expect(state.error?.code).toBe('too-large');
    expect(state.index?.plugins[0].id).toBe('yuna.remote-test');
  });

  it('索引损坏时保留 last-good 并标记 stale', async () => {
    await writeSource(tempRoot);
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(createIndex()), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response('{ not json', { status: 200 })) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      allowUnsignedIndex: true,
      ttlMs: 0,
    });

    await client.load();
    const state = await client.load();

    expect(state.status).toBe('stale');
    expect(state.error?.code).toBe('invalid-index');
    expect(state.cached).toBe(true);
    expect(state.index?.plugins).toHaveLength(1);
  });

  it('拒绝非 HTTPS 市场源', async () => {
    await fsp.mkdir(tempRoot, { recursive: true });
    await fsp.writeFile(
      path.join(tempRoot, 'marketplace-source.json'),
      JSON.stringify({ url: 'http://registry.example.com/index.json' }),
      'utf8',
    );
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      allowUnsignedIndex: true,
    });

    const state = await client.load();

    expect(state.status).toBe('error');
    expect(state.error?.code).toBe('not-https');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('有效签名的索引可以加载', async () => {
    await writeSource(tempRoot);
    const keys = createKeyPair();
    const trustedKeys: TrustedPluginKey[] = [
      { keyId: keys.keyId, publicKey: keys.publicKey },
    ];
    const raw = JSON.stringify(createIndex());
    const fetchImpl = jest.fn((input: RequestInfo | URL) =>
      Promise.resolve(
        String(input).endsWith('.sig')
          ? new Response(
              JSON.stringify(
                createSignature(keys.keyId, keys.privateKey, raw),
              ),
              { status: 200 },
            )
          : new Response(raw, { status: 200 }),
      ),
    ) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      trustedKeys,
    });

    const state = await client.load();
    expect(state.status).toBe('ready');
    expect(state.index?.plugins[0].id).toBe('yuna.remote-test');
  });

  it('签名缺失时拒绝索引', async () => {
    await writeSource(tempRoot);
    const raw = JSON.stringify(createIndex());
    const fetchImpl = jest.fn((input: RequestInfo | URL) =>
      Promise.resolve(
        String(input).endsWith('.sig')
          ? new Response(null, { status: 404 })
          : new Response(raw, { status: 200 }),
      ),
    ) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      trustedKeys: [{ keyId: 'market-key', publicKey: 'invalid' }],
    });

    const state = await client.load();
    expect(state.status).toBe('error');
    expect(state.error?.code).toBe('signature-missing');
  });

  it('签名无效时拒绝索引', async () => {
    await writeSource(tempRoot);
    const keys = createKeyPair();
    const raw = JSON.stringify(createIndex());
    const fetchImpl = jest.fn((input: RequestInfo | URL) =>
      Promise.resolve(
        String(input).endsWith('.sig')
          ? new Response(
              JSON.stringify(
                createSignature(keys.keyId, keys.privateKey, `${raw} `),
              ),
              { status: 200 },
            )
          : new Response(raw, { status: 200 }),
      ),
    ) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      trustedKeys: [{ keyId: keys.keyId, publicKey: keys.publicKey }],
    });

    const state = await client.load();
    expect(state.status).toBe('error');
    expect(state.error?.code).toBe('signature-invalid');
  });

  it('索引序号降低时拒绝降级并保留 last-good', async () => {
    await writeSource(tempRoot);
    const keys = createKeyPair();
    const trustedKeys: TrustedPluginKey[] = [
      { keyId: keys.keyId, publicKey: keys.publicKey },
    ];
    const newer = JSON.stringify({ ...createIndex(), sequence: 5 });
    const older = JSON.stringify({ ...createIndex(), sequence: 4 });
    const raws = [newer, older];
    let indexCalls = 0;
    let currentRaw = newer;
    const fetchImpl = jest.fn((input: RequestInfo | URL) => {
      if (String(input).endsWith('.sig')) {
        return Promise.resolve(
          new Response(
            JSON.stringify(
              createSignature(keys.keyId, keys.privateKey, currentRaw),
            ),
            { status: 200 },
          ),
        );
      }
      currentRaw = raws[indexCalls] ?? older;
      indexCalls += 1;
      return Promise.resolve(new Response(currentRaw, { status: 200 }));
    }) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      trustedKeys,
      ttlMs: 0,
    });

    await client.load();
    const state = await client.load();
    expect(state.status).toBe('stale');
    expect(state.error?.code).toBe('index-rollback');
    expect(state.index?.sequence).toBe(5);
  });

  it('拒绝私有地址市场源', async () => {
    await fsp.mkdir(tempRoot, { recursive: true });
    await fsp.writeFile(
      path.join(tempRoot, 'marketplace-source.json'),
      JSON.stringify({ url: 'https://127.0.0.1/index.json' }),
      'utf8',
    );
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
    });

    const state = await client.load();
    expect(state.status).toBe('error');
    expect(state.error?.code).toBe('private-address');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('加载 v2 索引', async () => {
    await writeSource(tempRoot);
    const raw = JSON.stringify({
      version: 2,
      plugins: [
        {
          id: 'example.v2',
          listing: {
            defaultLocale: 'en-US',
            localizations: { 'en-US': { name: 'V2', description: 'V2 plugin' } },
          },
          version: '2.0.0',
          author: { name: 'Example' },
          engines: { yuna: '>=1.0.0' },
        },
      ],
    });
    const fetchImpl = jest.fn(() =>
      Promise.resolve(new Response(raw, { status: 200 })),
    ) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      allowUnsignedIndex: true,
    });

    const state = await client.load();
    expect(state.status).toBe('ready');
    expect(state.index?.schemaVersion).toBe(2);
    expect(state.index?.plugins[0].engines?.yuna).toBe('>=1.0.0');
  });

  it('索引签名者变化时拒绝并保留 last-good', async () => {
    await writeSource(tempRoot);
    const keyA = createKeyPair();
    const keyB = createKeyPair();
    const trustedKeys: TrustedPluginKey[] = [
      { keyId: keyA.keyId, publicKey: keyA.publicKey },
      { keyId: 'second-key', publicKey: keyB.publicKey },
    ];
    const rawA = JSON.stringify({ ...createIndex(), sequence: 1 });
    const rawB = JSON.stringify({ ...createIndex(), sequence: 2 });
    let indexCalls = 0;
    let currentRaw = rawA;
    let currentKey = keyA;
    const fetchImpl = jest.fn((input: RequestInfo | URL) => {
      if (String(input).endsWith('.sig')) {
        return Promise.resolve(
          new Response(
            JSON.stringify(
              createSignature(
                currentKey.keyId,
                currentKey.privateKey,
                currentRaw,
              ),
            ),
            { status: 200 },
          ),
        );
      }
      currentRaw = indexCalls === 0 ? rawA : rawB;
      currentKey =
        indexCalls === 0 ? keyA : { ...keyB, keyId: 'second-key' };
      indexCalls += 1;
      return Promise.resolve(new Response(currentRaw, { status: 200 }));
    }) as unknown as typeof fetch;
    const client = new MarketplaceIndexClient({
      baseDir: tempRoot,
      resolveHost: publicResolveHost,
      fetchImpl,
      trustedKeys,
      ttlMs: 0,
    });

    const first = await client.load();
    expect(first.status).toBe('ready');
    const second = await client.load();
    expect(second.status).toBe('stale');
    expect(second.error?.code).toBe('publisher-untrusted');
    expect(second.index?.sequence).toBe(1);
  });
});