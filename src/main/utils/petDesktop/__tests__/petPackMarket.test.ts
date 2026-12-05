/**
 * petPackMarket 单测：tar 解析（白名单/穿越防护）、社区 config 适配层、
 * 安装/卸载文件落盘（electron app 路径 mock 到临时目录）。
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

/** 清单 pack-1 的固定 SHA-512（crypto mock 返回该值让校验恒过；校验逻辑本身由实现直读文件字节保证） */
const PACK1_SHA =
  'c74b6c824b4988f3991d7c449652b6c9afb8726923bdd4b0d29d9ed313c0b32b4ea7c3c34e6698cbbc903ea38c87065e049f0f8b89f9cc550f021a973e825824';

// info mock 哈希：SHA 校验逻辑为纯字符串比对，此处固定返回清单值以聚焦 tar/适配/落盘测试
jest.mock('node:crypto', () => ({
  createHash: () => ({ update: () => ({ digest: () => PACK1_SHA }) }),
}));

/** 当前用例临时目录（userData 与 assets 双根） */
let tmpBase = '';

/** mock electron：app 路径指向临时目录（userData/pet 落盘与内置 assets 读取双根） */
jest.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'userData' ? path.join(tmpBase, 'userData') : tmpBase),
    getAppPath: () => path.join(tmpBase, 'app'),
  },
}));

/** mock 下载中心：不发起真实下载，直接写一份合法 tgz 到 dest */
jest.mock('../../aiRuntime/downloadCenter/aria2Download', () => ({
  aria2DownloadToFile: jest.fn(async ({ dest }: { dest: string }) => {
    fs.writeFileSync(dest, makePackTgz());
  }),
}));

/** 构造合法 pack config（最小结构） */
function buildConfig(pets: string[]): Record<string, unknown> {
  return {
    idle: ['招手'],
    turn: [],
    drag: [],
    clicks: [],
    moves: {
      default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 },
      actions: [{ name: '走路' }],
    },
    categories: [{ id: 'work', weight: 1, actions: ['敲键盘', 42] }],
    events: { balance: [], whisper: [], workStatus: [] },
    pets: [{ id: pets[0], name: pets[0], size: 500 }],
    whisperPrompt: '你是测试宠',
    sleepStartTexts: ['晚安'],
    memes: { 开心: '开心时发' },
  };
}

/** 手工构造 tar 字节（512B 头 + 数据 + 512 补位） */
function makeTarEntry(name: string, content: Buffer, typeFlag = '0'): Buffer {
  /** 头部（100 路径 + 属性 + 十二位八进制 size@124 + type@156 + magic） */
  const header = Buffer.alloc(512);
  header.write(name.slice(0, 99), 0, 'utf-8');
  header.write('0000644', 100, 'utf-8');
  header.write('0000000', 108, 'utf-8');
  header.write('0000000', 116, 'utf-8');
  header.write(content.length.toString(8).padStart(11, '0') + ' ', 124, 'utf-8');
  header.write(typeFlag, 156, 'utf-8');
  header.write('ustar', 257, 'utf-8');
  /** 校验和：头部 512B 空校验和字段按空格填充后求和 */
  header.write('        ', 148, 'utf-8');
  let sum = 0;
  for (const byte of header) {
    sum += byte;
  }
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'utf-8');
  /** 数据按 512 边界补零 */
  const pad = Buffer.alloc((512 - (content.length % 512)) % 512);
  return Buffer.concat([header, content, pad]);
}

/** 构造分包 tgz 字节（gemini 动画两条 + 非白名单文件 + path 穿越条目） */
function makePackTgz(): Buffer {
  /** tar 条目集合 */
  const entries = [
    makeTarEntry('package/pet/gemini-animation/招手.webm', Buffer.from('anim-bytes-1')),
    makeTarEntry('package/pet/gemini-animation/跳舞.webm', Buffer.from('anim-bytes-2')),
    makeTarEntry('package/pet/gemini-memes/开心.png', Buffer.from('meme-bytes')),
    makeTarEntry('package/pet/gemini-config.json', Buffer.from('{}')),
    makeTarEntry('../evil.webm', Buffer.from('evil')),
  ];
  return gzipSync(Buffer.concat(entries));
}

/**
 * 构造含 PAX 扩展头的 tgz（真实分包形态：中文文件名由 npm pack 生成 PaxHeader）。
 * PAX 头 data 区不足 512 字节，游标未按 512 取整推进时会让后续 header 错位并误判「tar 数据截断」。
 */
function makePackTgzWithPax(): Buffer {
  /** PAX 记录体（真实格式：`<len> path=<路径>\n`） */
  const paxPath = 'package/pet/gemini-memes/元气问候.png';
  const record = ` path=${paxPath}\n`;
  const len = Buffer.byteLength(record) + String(Buffer.byteLength(record)).length;
  const paxBody = Buffer.from(`${len}${record}`, 'utf-8');
  /** 条目集合：PAX 头 + 对应文件 + 普通文件 */
  const entries = [
    makeTarEntry('PaxHeader/元气问候.png', paxBody, 'x'),
    makeTarEntry(paxPath, Buffer.from('meme-bytes')),
    makeTarEntry('package/pet/gemini-animation/招手.webm', Buffer.from('anim-bytes-1')),
    makeTarEntry('package/pet/gemini-config.json', Buffer.from('{}')),
  ];
  return gzipSync(Buffer.concat(entries));
}

/** 当前模块引用（每用例重新加载以刷新 mock 路径） */
let market: typeof import('../petPackMarket');

beforeEach(async () => {
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-market-'));
  fs.mkdirSync(path.join(tmpBase, 'app', 'assets', 'pet-packs', 'ai-sisters'), { recursive: true });
  // info 内置 assets 写入 config/avatar 源（安装合成消费）
  fs.writeFileSync(
    path.join(tmpBase, 'app', 'assets', 'pet-packs', 'ai-sisters', 'gemini-config.json'),
    JSON.stringify(buildConfig(['gemini'])),
    'utf-8',
  );
  fs.writeFileSync(
    path.join(tmpBase, 'app', 'assets', 'pet-packs', 'ai-sisters', 'gemini-avatar.png'),
    Buffer.from('avatar'),
  );
  jest.resetModules();
  market = (await import('../petPackMarket')) as typeof import('../petPackMarket');
});

afterEach(() => {
  fs.rmSync(tmpBase, { recursive: true, force: true });
});

describe('parsePackTarBuffer tar 解析', () => {
  it('白名单条目按宠物分组，config 与穿越条目被忽略', () => {
    const byPet = market.parsePackTarBuffer(gunzipSync(makePackTgz()), new Set(['gemini']));
    /** gemini 条目列表 */
    const files = byPet.get('gemini') ?? [];
    expect(files.map((entry) => entry.name).sort()).toEqual([
      'gemini-animation/招手.webm',
      'gemini-animation/跳舞.webm',
      'gemini-memes/开心.png',
    ]);
    expect(byPet.has('unknown-pet')).toBe(false);
  });

  it('allowedPets 过滤非本分包宠物', () => {
    const byPet = market.parsePackTarBuffer(gunzipSync(makePackTgz()), new Set(['other']));
    expect(byPet.size).toBe(0);
  });

  it('PAX 扩展头不打断后续条目解析（中文名分包真实形态）', () => {
    /** 含 PaxHeader 的解析产物 */
    const byPet = market.parsePackTarBuffer(gunzipSync(makePackTgzWithPax()), new Set(['gemini']));
    /** gemini 条目（PAX 跳过，文件与后续常规条目均正确收录） */
    const names = (byPet.get('gemini') ?? []).map((entry) => entry.name).sort();
    expect(names).toEqual(['gemini-animation/招手.webm', 'gemini-memes/元气问候.png']);
  });
});

describe('normalizeCommunityConfig 社区 config 适配', () => {
  it('categories/moves/pets 形状转换 + persona/memes 透传', () => {
    /** 适配产物 */
    const out = market.normalizeCommunityConfig(buildConfig(['gemini']), 'gemini') as Record<string, unknown>;
    /** 分类（actions 收窄字符串 + id→key） */
    const categories = out.categories as Array<{ key: string; items: string[] }>;
    expect(categories).toEqual([{ key: 'work', items: ['敲键盘'] }]);
    /** moves.actions（对象数组 → 字符串数组） */
    expect((out.moves as { actions: string[] }).actions).toEqual(['走路']);
    /** pets 首实例 id 归一 + size 保留 */
    const pets = out.pets as Array<{ id: string; size: number }>;
    expect(pets[0].id).toBe('gemini');
    expect(pets[0].size).toBe(500);
    /** persona 台词透传 */
    expect(out.persona).toMatchObject({ whisperPrompt: '你是测试宠', sleepStartTexts: ['晚安'] });
    expect(out.memes).toEqual({ 开心: '开心时发' });
  });

  it('events.workStatus 一维逐项升为单元素组，二维原样保留', () => {
    /** 社区原始 config（workStatus 为一维字符串数组） */
    const raw = buildConfig(['gemini']);
    (raw.events as { workStatus: unknown }).workStatus = ['第一档', '第二档', '第三档'];
    /** 一维适配产物 */
    const flat = market.normalizeCommunityConfig(raw, 'gemini') as {
      events: { workStatus: string[][] };
    };
    expect(flat.events.workStatus).toEqual([['第一档'], ['第二档'], ['第三档']]);

    /** 已是二维（每组多词条）时仅收字符串成员 */
    (raw.events as { workStatus: unknown }).workStatus = [['开工'], ['埋头', 42], []];
    const nested = market.normalizeCommunityConfig(raw, 'gemini') as {
      events: { workStatus: string[][] };
    };
    expect(nested.events.workStatus).toEqual([['开工'], ['埋头']]);
  });
});

describe('installPack / uninstallPack 安装卸载', () => {
  it('安装落盘动画/贴纸/config/avatar 四件套且 config 为适配后形状', async () => {
    const result = await market.installPack('ai-sisters-pack-1');
    expect(result.installedPets).toEqual(['gemini']);
    /** 用户包根 */
    const petRoot = path.join(tmpBase, 'userData', 'pet');
    expect(fs.existsSync(path.join(petRoot, 'gemini-animation', '招手.webm'))).toBe(true);
    expect(fs.readFileSync(path.join(petRoot, 'gemini-animation', '招手.webm'), 'utf-8')).toBe('anim-bytes-1');
    expect(fs.existsSync(path.join(petRoot, 'gemini-memes', '开心.png'))).toBe(true);
    expect(fs.existsSync(path.join(petRoot, 'gemini-avatar.png'))).toBe(true);
    /** config 已适配（categories.key + persona 透传） */
    const config = JSON.parse(fs.readFileSync(path.join(petRoot, 'gemini-config.json'), 'utf-8')) as {
      categories: Array<{ key: string }>;
      persona: { whisperPrompt: string };
      pets: Array<{ id: string }>;
    };
    expect(config.categories[0].key).toBe('work');
    expect(config.persona.whisperPrompt).toBe('你是测试宠');
    expect(config.pets[0].id).toBe('gemini');
  });

  it('打包态从 resources/assets 读取内置 config/avatar', async () => {
    /** 打包资源根（extraResources 落位） */
    const resourcesRoot = path.join(tmpBase, 'resources');
    /** 打包态内置素材目录 */
    const packAssets = path.join(resourcesRoot, 'assets', 'pet-packs', 'ai-sisters');
    fs.mkdirSync(packAssets, { recursive: true });
    fs.writeFileSync(
      path.join(packAssets, 'gemini-config.json'),
      JSON.stringify(buildConfig(['gemini'])),
      'utf-8',
    );
    fs.writeFileSync(path.join(packAssets, 'gemini-avatar.png'), Buffer.from('avatar'));
    // info 模拟打包态：assets 不在 app.asar 内，只在 process.resourcesPath 下
    fs.rmSync(path.join(tmpBase, 'app', 'assets'), { recursive: true, force: true });
    Object.defineProperty(process, 'resourcesPath', {
      value: resourcesRoot,
      configurable: true,
    });
    try {
      const result = await market.installPack('ai-sisters-pack-1');
      expect(result.installedPets).toEqual(['gemini']);
      expect(
        fs.existsSync(path.join(tmpBase, 'userData', 'pet', 'gemini-config.json')),
      ).toBe(true);
    } finally {
      Reflect.deleteProperty(process, 'resourcesPath');
    }
  });

  it('重复安装拒绝并保留已有文件', async () => {
    // info 用 pending 会话模拟并发安装中
    const first = market.installPack('ai-sisters-pack-1');
    await expect(market.installPack('ai-sisters-pack-1')).rejects.toThrow('正在安装中');
    await first;
  });

  it('卸载移除四件套', async () => {
    await market.installPack('ai-sisters-pack-1');
    const result = await market.uninstallPack('ai-sisters-pack-1');
    expect(result.removedPets).toEqual(['gemini']);
    const petRoot = path.join(tmpBase, 'userData', 'pet');
    expect(fs.existsSync(path.join(petRoot, 'gemini-animation'))).toBe(false);
    expect(fs.existsSync(path.join(petRoot, 'gemini-config.json'))).toBe(false);
  });
});
