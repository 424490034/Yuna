import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MAX_APP_LINK_BYTES,
  ProtocolIngressQueue,
  isTorrentFilePath,
  parseYunaDeepLink,
  readTorrentFilePayload,
  resolveProtocolIngress,
} from '../ProtocolManager';

/** 测试用磁力链接 */
const MAGNET = `magnet:?xt=urn:btih:${'a'.repeat(40)}`;

describe('parseYunaDeepLink', () => {
  it('接受下载中心导航路由', () => {
    expect(parseYunaDeepLink('yuna://downloads')).toEqual({
      kind: 'navigate',
      navKey: 'downloads',
    });
    expect(parseYunaDeepLink('yuna://downloads/')).toEqual({
      kind: 'navigate',
      navKey: 'downloads',
    });
    expect(parseYunaDeepLink('yuna://settings')).toEqual({
      kind: 'navigate',
      navKey: 'settings',
    });
  });

  it('接受任务路由并保留 GID', () => {
    expect(parseYunaDeepLink('yuna://task/AbC123')).toEqual({
      kind: 'task',
      gid: 'AbC123',
    });
    expect(parseYunaDeepLink('yuna://task/AbC123/')).toEqual({
      kind: 'task',
      gid: 'AbC123',
    });
  });

  it('接受新增任务预填并只解码一次', () => {
    const url = 'https://example.com/file%20name.zip?token=a%2Bb#part';
    expect(
      parseYunaDeepLink(`yuna://add?url=${encodeURIComponent(url)}`),
    ).toEqual({ kind: 'add', url });
  });

  it('接受磁力链接预填', () => {
    expect(
      parseYunaDeepLink(`yuna://add?url=${encodeURIComponent(MAGNET)}`),
    ).toEqual({ kind: 'add', url: MAGNET });
  });

  it('解析裸协议为展示入口', () => {
    expect(parseYunaDeepLink('yuna://')).toEqual({ kind: 'show' });
  });

  it('拒绝未知路由', () => {
    expect(parseYunaDeepLink('yuna://unknown')).toEqual({
      kind: 'rejected',
      reason: 'unsupportedRoute',
    });
    expect(parseYunaDeepLink('yuna://downloads/active')).toEqual({
      kind: 'rejected',
      reason: 'unsupportedRoute',
    });
  });

  it('拒绝重复与未知参数', () => {
    expect(
      parseYunaDeepLink(
        'yuna://add?url=https%3A%2F%2Fa.com%2Fa&url=https%3A%2F%2Fb.com%2Fb',
      ),
    ).toEqual({ kind: 'rejected', reason: 'invalidLink' });
    expect(parseYunaDeepLink('yuna://downloads?x=1')).toEqual({
      kind: 'rejected',
      reason: 'unsupportedParameters',
    });
    expect(parseYunaDeepLink('yuna://task/abc?x=1')).toEqual({
      kind: 'rejected',
      reason: 'unsupportedParameters',
    });
  });

  it('拒绝凭据、fragment、本地路径与无效来源', () => {
    expect(
      parseYunaDeepLink(
        'yuna://add?url=https%3A%2F%2Fuser%3Apass%40example.com%2Fa',
      ),
    ).toEqual({ kind: 'rejected', reason: 'invalidSource' });
    expect(parseYunaDeepLink('yuna://downloads#fragment')).toEqual({
      kind: 'rejected',
      reason: 'invalidLink',
    });
    expect(
      parseYunaDeepLink('yuna://add?url=file%3A%2F%2F%2Ftmp%2Fa'),
    ).toEqual({ kind: 'rejected', reason: 'invalidSource' });
  });

  it('拒绝超长载荷', () => {
    expect(
      parseYunaDeepLink(`yuna://add?url=${'a'.repeat(MAX_APP_LINK_BYTES)}`),
    ).toEqual({ kind: 'rejected', reason: 'invalidLink' });
  });

  it.each([
    'yuna://user@downloads',
    'yuna://downloads:80',
    'yuna://task/',
    'yuna://task/a/b',
    'yuna://task/%2e%2e',
    'yuna://task/abc%00',
    'yuna://task/a%20b',
    'yuna://task/abc\n',
  ])('拒绝畸形链接：%s', (raw) => {
    expect(parseYunaDeepLink(raw)).toEqual({
      kind: 'rejected',
      reason: 'invalidLink',
    });
  });
});

describe('resolveProtocolIngress', () => {
  it('接受 HTTP、HTTPS、FTP 与磁力链接', () => {
    expect(resolveProtocolIngress('https://example.com/a.zip')).toEqual({
      kind: 'add',
      mode: 'links',
      url: 'https://example.com/a.zip',
    });
    expect(resolveProtocolIngress('ftp://example.com/a.zip')).toEqual({
      kind: 'add',
      mode: 'links',
      url: 'ftp://example.com/a.zip',
    });
    expect(resolveProtocolIngress(MAGNET)).toEqual({
      kind: 'add',
      mode: 'links',
      url: MAGNET,
    });
  });

  it('映射 yuna 与旧版应用协议', () => {
    expect(resolveProtocolIngress('yuna://settings')).toEqual({
      kind: 'navigate',
      navKey: 'settings',
    });
    expect(resolveProtocolIngress('yuna://add?url=https%3A%2F%2Fa.com%2Fa')).toEqual(
      { kind: 'add', mode: 'links', url: 'https://a.com/a' },
    );
    expect(resolveProtocolIngress('motrix://task-list')).toEqual({
      kind: 'navigate',
      navKey: 'downloads',
    });
    expect(resolveProtocolIngress('mo://new-bt-task')).toEqual({
      kind: 'add',
      mode: 'torrent',
    });
  });

  it('拒绝无效来源与退役命令', () => {
    expect(resolveProtocolIngress('file:///tmp/a')).toBeNull();
    expect(resolveProtocolIngress('motrix://pause-all-task')).toEqual({
      kind: 'rejected',
      reason: 'retiredCommand',
    });
    expect(resolveProtocolIngress('unknown://a')).toBeNull();
  });
});

describe('ProtocolIngressQueue', () => {
  it('消费函数就绪前保持排队，就绪后按序串行消费', async () => {
    const queue = new ProtocolIngressQueue();
    const seen: string[] = [];
    queue.push({ kind: 'add', mode: 'links', url: 'https://a.com/a' });
    queue.push({ kind: 'add', mode: 'links', url: 'https://b.com/b' });
    expect(queue.size).toBe(2);
    queue.setConsumer(async (item) => {
      if (item.kind !== 'add' || !item.url) {
        return;
      }
      const url = item.url;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, url.includes('a.com') ? 20 : 0);
      });
      seen.push(url);
    });
    await queue.whenIdle();
    expect(seen).toEqual(['https://a.com/a', 'https://b.com/b']);
  });

  it('种子文件按到达顺序入队并忽略非种子路径', async () => {
    const queue = new ProtocolIngressQueue();
    const seen: string[] = [];
    queue.setConsumer((item) => {
      if (item.kind === 'torrent') {
        seen.push(item.filePath);
      }
    });
    queue.pushTorrentFile(join(tmpdir(), 'a.torrent'));
    queue.pushTorrentFile(join(tmpdir(), 'b.torrent'));
    queue.pushTorrentFile(join(tmpdir(), 'c.txt'));
    await queue.whenIdle();
    expect(seen).toEqual([
      join(tmpdir(), 'a.torrent'),
      join(tmpdir(), 'b.torrent'),
    ]);
  });
});

describe('种子文件预填', () => {
  let dir = '';

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'yuna-protocol-'));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('读取 .torrent 文件并转为 Base64 预填', async () => {
    const filePath = join(dir, 'demo.torrent');
    const data = Buffer.from('d4:infod4:name4:demoee');
    await writeFile(filePath, data);
    expect(isTorrentFilePath(filePath)).toBe(true);
    const payload = await readTorrentFilePayload(filePath);
    expect(payload?.name).toBe('demo.torrent');
    expect(Buffer.from(payload?.base64 ?? '', 'base64').equals(data)).toBe(
      true,
    );
  });

  it('忽略非 .torrent 文件', async () => {
    const filePath = join(dir, 'demo.txt');
    await writeFile(filePath, 'not-a-torrent');
    expect(isTorrentFilePath(filePath)).toBe(false);
    await expect(readTorrentFilePayload(filePath)).resolves.toBeNull();
  });
});
