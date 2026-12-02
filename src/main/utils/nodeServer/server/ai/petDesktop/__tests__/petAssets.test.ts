// info petAssets 静态素材路由单测：合法文件 200、缺 root/缺文件/穿越 404
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { LogicFuncProps } from '../../../../router';
import { SourceEnum } from '../../../../consts/router';
import type { StoreApi } from 'src/main/preload';

/** electron mock 共享夹具状态（jest.mock 工厂引用 mock 前缀变量） */
const mockFixtureState = { userDataBase: '', appBase: '' };

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => mockFixtureState.userDataBase),
    getAppPath: jest.fn(() => mockFixtureState.appBase),
  },
}));

import petAssetFile, { collectPetPacks } from '../petAssets';

/** 生成一份合法 pack 配置 */
function buildConfig(pets: string[]): string {
  return JSON.stringify({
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
  });
}

/** 响应桩接口（断言用） */
interface TestResponse {
  status: jest.Mock;
  setHeader: jest.Mock;
  send: jest.Mock;
  json: jest.Mock;
}

/** 响应桩（记录 status/send/json 调用） */
function buildRes(): TestResponse {
  return {
    status: jest.fn().mockReturnThis(),
    setHeader: jest.fn(),
    send: jest.fn(),
    json: jest.fn(),
  };
}

/** 构造 handler 完整 props（补齐 LogicFuncProps 必需字段，GET 静态路由走 express params） */
function buildProps(root: string, file: string): LogicFuncProps<unknown, unknown> {
  /** 响应桩 */
  const res = buildRes();
  /** 请求桩（params 供 handler 取 :root/:file，其余字段按 express Request 形状补齐） */
  const req = {
    params: { root, file },
    headers: {},
    query: {},
    body: {},
  } as unknown as Request;
  return {
    source: SourceEnum.Request,
    store: {
      set: () => {},
      get: <T>(_key: string) => undefined as T,
      delete: () => {},
      has: () => false,
    } as unknown as StoreApi,
    socket: { on: () => {}, emit: () => {} } as unknown as LogicFuncProps<unknown, unknown>['socket'],
    mainWindow: null as unknown as LogicFuncProps<unknown, unknown>['mainWindow'],
    requestBody: req,
    responseBody: res as unknown as { body: unknown } & Response,
  };
}

/** 临时夹具目录 */
let tmpBase = '';

beforeAll(() => {
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-asset-'));
  mockFixtureState.userDataBase = tmpBase;
  mockFixtureState.appBase = tmpBase;
  // info userData 轨：tmp/pet/pig 包（animUrlBase /pet-asset/pig）
  const petRoot = path.join(tmpBase, 'pet');
  fs.mkdirSync(path.join(petRoot, 'pig-animation'), { recursive: true });
  fs.writeFileSync(path.join(petRoot, 'pig-config.json'), buildConfig(['pig']), 'utf-8');
  fs.writeFileSync(path.join(petRoot, 'pig-animation', 'idle.webm'), 'x', 'utf-8');
});

afterAll(() => {
  fs.rmSync(tmpBase, { recursive: true, force: true });
});

describe('petAssetFile 静态素材路由', () => {
  it('合法 root + 文件返回 200 并发送文件字节', async () => {
    const props = buildProps('pig', 'idle.webm');
    await petAssetFile(props);
    const res = props.responseBody;
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith(expect.anything());
  });

  it('未注册 root（含 main 前端 glob 包）返回 404', async () => {
    const props = buildProps('main', 'idle.webm');
    await petAssetFile(props);
    expect(props.responseBody.status).toHaveBeenCalledWith(404);
    expect(props.responseBody.json).toHaveBeenCalledWith(
      expect.objectContaining({ ok: false }),
    );
  });

  it('文件不存在返回 404', async () => {
    const props = buildProps('pig', 'missing.webm');
    await petAssetFile(props);
    expect(props.responseBody.status).toHaveBeenCalledWith(404);
  });

  it('目录穿越参数拒绝并返回 404', async () => {
    const props = buildProps('pig', '../pet/pig-config.json');
    await petAssetFile(props);
    expect(props.responseBody.status).toHaveBeenCalledWith(404);
  });

  it('打包态从 resources/assets/pet 扫描内置包', () => {
    /** 打包资源根（extraResources 落位） */
    const resourcesRoot = path.join(tmpBase, 'resources');
    /** 打包态内置皮肤目录 */
    const builtinRoot = path.join(resourcesRoot, 'assets', 'pet');
    fs.mkdirSync(path.join(builtinRoot, 'builtin-animation'), { recursive: true });
    fs.writeFileSync(path.join(builtinRoot, 'builtin-config.json'), buildConfig(['builtin']), 'utf-8');
    fs.writeFileSync(path.join(builtinRoot, 'builtin-animation', 'idle.webm'), 'x', 'utf-8');
    Object.defineProperty(process, 'resourcesPath', {
      value: resourcesRoot,
      configurable: true,
    });
    try {
      expect(collectPetPacks().some((pack) => pack.root === 'builtin')).toBe(true);
    } finally {
      Reflect.deleteProperty(process, 'resourcesPath');
      fs.rmSync(resourcesRoot, { recursive: true, force: true });
    }
  });
});
