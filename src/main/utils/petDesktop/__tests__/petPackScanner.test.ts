// info petPackScanner 单测：双轨扫描、非法配置跳过与报错、实例 id 全局唯一、素材 URL 隔离与目录穿越防护
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  scanPetPacks,
  resolveAssetUrl,
  resolveAssetFilePath,
  hasMemeDir,
  resolveMemeFilePath,
} from '../petPackScanner';

/** 生成一份合法 pack 配置（最小合法结构 + 指定实例 id） */
function buildConfig(pets: string[]): Record<string, unknown> {
  return {
    idle: ['idle-a'],
    turn: [],
    drag: [],
    clicks: [],
    moves: {
      default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 },
      actions: [],
    },
    categories: [],
    events: { balance: [], whisper: [], workStatus: [] },
    pets,
  };
}

/** 当前用例的临时目录（builtin + userData 双轨） */
let tmpBase = '';

/** 内置包基准目录 */
let builtinRoot = '';

/** 用户包基准目录（userData/pet） */
let userDataRoot = '';

/** 写入一个 pack：config json + 动画目录 */
function writePack(
  base: string,
  name: string,
  configRaw: string | Record<string, unknown>,
  files: string[],
): void {
  fs.mkdirSync(path.join(base, `${name}-animation`), { recursive: true });
  const raw = typeof configRaw === 'string' ? configRaw : JSON.stringify(configRaw);
  fs.writeFileSync(path.join(base, `${name}-config.json`), raw, 'utf-8');
  for (const file of files) {
    fs.writeFileSync(path.join(base, `${name}-animation`, file), 'x', 'utf-8');
  }
}

beforeEach(() => {
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-pack-'));
  builtinRoot = path.join(tmpBase, 'builtin');
  userDataRoot = path.join(tmpBase, 'userData', 'pet');
  fs.mkdirSync(builtinRoot, { recursive: true });
  fs.mkdirSync(userDataRoot, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpBase, { recursive: true, force: true });
});

describe('scanPetPacks 双轨扫描', () => {
  it('内置与 userData 两轨合法 pack 均能扫出并携带 URL 基址', () => {
    writePack(builtinRoot, 'blue', buildConfig(['blue']), ['swim.webm']);
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    const result = scanPetPacks(userDataRoot, builtinRoot);
    const roots = result.packs.map((entry) => entry.root).sort();
    expect(roots).toEqual(['blue', 'pig']);
    const pig = result.packs.find((entry) => entry.root === 'pig');
    expect(pig?.animUrlBase).toBe('/pet-asset/pig');
    expect(pig?.config.pets).toEqual(['pig']);
    expect(result.errors).toEqual([]);
  });

  it('内置目录不存在时仅返回 userData 扫描结果且不报错', () => {
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    const result = scanPetPacks(userDataRoot, path.join(tmpBase, 'nope'));
    expect(result.packs.map((entry) => entry.root)).toEqual(['pig']);
    expect(result.errors).toEqual([]);
  });

  it('非法 JSON 跳过该 pack 并收集 { root, error }', () => {
    writePack(builtinRoot, 'blue', buildConfig(['blue']), ['swim.webm']);
    writePack(userDataRoot, 'badpack', 'not-json-{{{', ['a.webm']);
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs.map((entry) => entry.root)).toEqual(['blue']);
    expect(result.errors).toEqual([
      { root: 'badpack', error: 'invalid-json' },
    ]);
  });

  it('config 存在但缺 -animation/ 目录时跳过并报错', () => {
    fs.writeFileSync(
      path.join(userDataRoot, 'half-config.json'),
      JSON.stringify(buildConfig(['half'])),
      'utf-8',
    );
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs).toEqual([]);
    expect(result.errors).toEqual([
      { root: 'half', error: 'anim-dir-missing' },
    ]);
  });

  it('动画目录存在但缺 config 时跳过并报错', () => {
    fs.mkdirSync(path.join(userDataRoot, 'nocfg-animation'));
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs).toEqual([]);
    expect(result.errors).toEqual([{ root: 'nocfg', error: 'config-missing' }]);
  });
});

describe('scanPetPacks 实例 id 全局唯一', () => {
  it('实例 id 与主宠物保留 id 冲突时跳过', () => {
    writePack(userDataRoot, 'pig', buildConfig(['main']), ['idle.webm']);
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs).toEqual([]);
    expect(result.errors).toEqual([
      { root: 'pig', error: 'id-conflict' },
    ]);
  });

  it('跨 pack 实例 id 冲突时后扫到的 pack 跳过（内置优先）', () => {
    writePack(builtinRoot, 'blue', buildConfig(['blue']), ['swim.webm']);
    writePack(userDataRoot, 'dup', buildConfig(['blue']), ['idle.webm']);
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs.map((entry) => entry.root)).toEqual(['blue']);
    expect(result.errors).toEqual([{ root: 'dup', error: 'id-conflict' }]);
  });

  it('同名 root 内置优先，userData 重复 root 跳过并报错', () => {
    writePack(builtinRoot, 'blue', buildConfig(['blue']), ['swim.webm']);
    writePack(userDataRoot, 'blue', buildConfig(['blue2']), ['idle.webm']);
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs.map((entry) => entry.root)).toEqual(['blue']);
    expect(result.errors).toEqual([{ root: 'blue', error: 'root-conflict' }]);
  });
});

describe('resolveAssetUrl / resolveAssetFilePath 素材隔离', () => {
  it('按 root 严格隔离：main 不返回 pig 的素材文件', () => {
    writePack(builtinRoot, 'blue', buildConfig(['blue']), ['swim.webm']);
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    scanPetPacks(userDataRoot, builtinRoot);
    expect(resolveAssetUrl('pig', 'idle.webm')).toBe('/pet-asset/pig/idle.webm');
    // info main 素材走前端本地 glob，主进程侧未注册 root 一律查不到
    expect(resolveAssetUrl('main', 'idle.webm')).toBeNull();
    expect(resolveAssetFilePath('main', 'idle.webm')).toBeNull();
  });

  it('目录穿越与非法文件名一律拒绝', () => {
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    scanPetPacks(userDataRoot, builtinRoot);
    expect(resolveAssetUrl('pig', '../pig-config.json')).toBeNull();
    expect(resolveAssetUrl('pig', '..\\secret.txt')).toBeNull();
    expect(resolveAssetUrl('pig', 'sub/idle.webm')).toBeNull();
    expect(resolveAssetUrl('pig', '')).toBeNull();
  });

  it('文件不存在返回 null（绝不回落其他 root）', () => {
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    scanPetPacks(userDataRoot, builtinRoot);
    expect(resolveAssetUrl('pig', 'missing.webm')).toBeNull();
    expect(resolveAssetUrl('unknown-root', 'idle.webm')).toBeNull();
  });

  it('resolveAssetFilePath 返回存在的磁盘绝对路径', () => {
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    scanPetPacks(userDataRoot, builtinRoot);
    const filePath = resolveAssetFilePath('pig', 'idle.webm');
    expect(filePath).not.toBeNull();
    expect(fs.existsSync(filePath as string)).toBe(true);
  });
});

describe('表情贴纸目录登记与取图', () => {
  it('存在 <root>-memes/ 时登记并给出 memeUrlBase', () => {
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    fs.mkdirSync(path.join(userDataRoot, 'pig-memes'));
    fs.writeFileSync(path.join(userDataRoot, 'pig-memes', '开心.png'), 'png', 'utf-8');
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs[0].memeUrlBase).toBe('/pet-meme/pig');
    expect(hasMemeDir('pig')).toBe(true);
    const memePath = resolveMemeFilePath('pig', '开心.png');
    expect(memePath).not.toBeNull();
    expect(fs.existsSync(memePath as string)).toBe(true);
  });

  it('无 memes 目录时不登记（贴纸路由 404）', () => {
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    scanPetPacks(userDataRoot, builtinRoot);
    expect(hasMemeDir('pig')).toBe(false);
    expect(resolveMemeFilePath('pig', '开心.png')).toBeNull();
  });

  it('存在 main-memes/ 时登记为 main 根（内置默认表情）', () => {
    fs.mkdirSync(path.join(builtinRoot, 'main-memes'), { recursive: true });
    fs.writeFileSync(path.join(builtinRoot, 'main-memes', 'Ciallo.png'), 'png', 'utf-8');
    scanPetPacks(userDataRoot, builtinRoot);
    expect(hasMemeDir('main')).toBe(true);
    const memePath = resolveMemeFilePath('main', 'Ciallo.png');
    expect(memePath).not.toBeNull();
    expect(fs.existsSync(memePath as string)).toBe(true);
  });

  it('贴纸取图同样拒绝穿越与非存在文件', () => {
    writePack(userDataRoot, 'pig', buildConfig(['pig']), ['idle.webm']);
    fs.mkdirSync(path.join(userDataRoot, 'pig-memes'));
    fs.writeFileSync(path.join(userDataRoot, 'pig-memes', '开心.png'), 'png', 'utf-8');
    scanPetPacks(userDataRoot, builtinRoot);
    expect(resolveMemeFilePath('pig', '../pig-config.json')).toBeNull();
    expect(resolveMemeFilePath('pig', 'missing.png')).toBeNull();
    expect(resolveMemeFilePath('unknown', '开心.png')).toBeNull();
  });

  it('workStatus 一维形状（社区原始）仍视为合法配置', () => {
    /** 社区一维 workStatus 配置 */
    const raw = buildConfig(['pig']);
    (raw.events as { workStatus: unknown }).workStatus = ['a', 'b'];
    writePack(userDataRoot, 'pig', raw, ['idle.webm']);
    const result = scanPetPacks(userDataRoot, builtinRoot);
    expect(result.packs.map((entry) => entry.root)).toEqual(['pig']);
    expect(result.errors).toEqual([]);
  });

  it('pets 为对象形态（社区包 { id, name, ... }）时仍合法且按 id 判重', () => {
    /** 社区对象形态 pets */
    const raw = buildConfig([]);
    raw.pets = [{ id: 'pig', name: '猪猪', size: 462 }];
    writePack(userDataRoot, 'pig', raw, ['idle.webm']);
    const objResult = scanPetPacks(userDataRoot, builtinRoot);
    expect(objResult.packs.map((entry) => entry.root)).toEqual(['pig']);
    expect(objResult.errors).toEqual([]);

    // info 对象形态仍参与 id 唯一性校验：撞保留 id 应跳过
    const dupRaw = buildConfig([]);
    dupRaw.pets = [{ id: 'main', name: '主宠' }];
    writePack(userDataRoot, 'dup', dupRaw, ['idle.webm']);
    const dupResult = scanPetPacks(userDataRoot, builtinRoot);
    expect(dupResult.errors).toEqual([{ root: 'dup', error: 'id-conflict' }]);
  });
});
