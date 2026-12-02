/**
 * petStageAssetUrl.test.ts — PetStage 素材 URL 改写测试。
 *
 * 验证主进程 petApi 下发的 /pet-asset/ 与 /pet-meme/ 相对路径在桌宠窗页面（origin 非 nodeServer）
 * 下被改写为 nodeServer 绝对地址；其他形态（内置表 URL/绝对地址）原样透传。
 */
import { resolvePetAssetUrl } from '../utils/assetUrl';

// info 端口读取依赖 storage 常量，无需 animations 模块（含 import.meta.glob）参与加载

/** 端口读取环境快照（用例间隔离恢复） */
const originalNodeEnv = process.env.NODE_ENV;

describe('resolvePetAssetUrl', () => {
  beforeEach(() => {
    // info 每用例清空 store 桥与端口环境，走缺省端口回退分支
    jest.resetModules();
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: undefined,
    });
  });

  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('pet-asset 相对路径在开发环境改写为 13114 绝对地址', () => {
    process.env.NODE_ENV = 'development';
    expect(resolvePetAssetUrl('/pet-asset/pig/idle.webm')).toBe(
      'http://127.0.0.1:13114/api/pet-asset/pig/idle.webm',
    );
  });

  it('pet-asset 相对路径在生产环境改写为 14520 绝对地址', () => {
    process.env.NODE_ENV = 'production';
    expect(resolvePetAssetUrl('/pet-asset/pig/idle.webm')).toBe(
      'http://127.0.0.1:14520/api/pet-asset/pig/idle.webm',
    );
  });

  it('store 配置了动态端口时优先使用', () => {
    process.env.NODE_ENV = 'production';
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        store: { get: (key: string) => (key === 'LOCAL_SERVE_PORT' ? 30000 : undefined) },
      },
    });
    expect(resolvePetAssetUrl('/pet-asset/pig/idle.webm')).toBe(
      'http://127.0.0.1:30000/api/pet-asset/pig/idle.webm',
    );
  });

  it('pet-meme 相对路径同样改写为 nodeServer 绝对地址', () => {
    process.env.NODE_ENV = 'development';
    expect(resolvePetAssetUrl('/pet-meme/pig/%E5%BC%80%E5%BF%83.png')).toBe(
      'http://127.0.0.1:13114/api/pet-meme/pig/%E5%BC%80%E5%BF%83.png',
    );
  });

  it('非 pet-asset 前缀的地址原样透传（内置表 blob/绝对地址）', () => {
    process.env.NODE_ENV = 'development';
    expect(resolvePetAssetUrl('blob:mock-url')).toBe('blob:mock-url');
    expect(resolvePetAssetUrl('https://example.com/a.webm')).toBe('https://example.com/a.webm');
  });
});
