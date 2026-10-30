/**
 * 壁纸域轮次行为测试：提示词迁移、特性判定、只读门控、工具注册与写类审批。
 *
 * 壁纸工具实现以替身注入（动态导入路径与生产一致），用例不触达壁纸库与桌面窗口。
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  resolveWallpaperDomainTurn,
  shouldActivateWallpaperDomain,
  shouldRegisterWallpaperDomain,
} from '../wallpaperDomain';
import { WALLPAPER_SYSTEM_PROMPT } from '../wallpaper/prompts';
import {
  buildWallpaperDomainToolSet,
  isWallpaperWriteToolName,
} from '../wallpaper/tools';

/** 壁纸域写类工具注册名（手写独立期望集，不读取实现清单；与各实现 name 字段一致） */
const EXPECTED_WRITE_KEYS = ['batch_add_wallpapers', 'edit_wallpaper_setting', 'switchWallpaper'];

/** 壁纸域只读工具注册名（手写独立期望集，不读取实现清单） */
const EXPECTED_READONLY_KEYS = ['get_wallpaper_settings', 'queryWallpaperList'];

/** 壁纸工具替身描述前缀（验证工具集复用实现描述，不另写文案） */
const MOCK_DESCRIPTION_PREFIX = 'mock-wallpaper-tool:';

/**
 * 生成壁纸工具替身模块（描述/参数转发可断言，执行返回固定文本）
 * @param toolName 实现导出的工具键
 * @param registeredName 实现声明的注册名（与 name 字段一致）
 * @returns jest 模块替身
 */
function buildMockModule(toolName: string, registeredName: string): Record<string, unknown> {
  return {
    [toolName]: {
      name: registeredName,
      description: `${MOCK_DESCRIPTION_PREFIX}${toolName}`,
      parameters: { type: 'object', properties: {} },
      execute: jest.fn(async () => `${toolName}-ok`),
    },
  };
}

// info 五个壁纸工具实现替身（路径与生产动态导入一致，注册名按实现声明）
jest.mock('../../../../ai/tools/wallpaper/queryWallpaperList', () =>
  buildMockModule('queryWallpaperList', 'queryWallpaperList'),
);
jest.mock('../../../../ai/tools/wallpaper/getWallpaperSettings', () =>
  buildMockModule('getWallpaperSettings', 'get_wallpaper_settings'),
);
jest.mock('../../../../ai/tools/wallpaper/switchWallpaper', () =>
  buildMockModule('switchWallpaper', 'switchWallpaper'),
);
jest.mock('../../../../ai/tools/wallpaper/batchAddWallpapers', () =>
  buildMockModule('batchAddWallpapers', 'batch_add_wallpapers'),
);
jest.mock('../../../../ai/tools/wallpaper/editWallpaperSetting', () =>
  buildMockModule('editWallpaperSetting', 'edit_wallpaper_setting'),
);

/**
 * 取工具执行器（缺失即失败）
 * @param set 工具集
 * @param name 工具注册名
 */
function getEntry(
  set: Record<string, unknown>,
  name: string,
): { description?: string; execute: (input: unknown) => Promise<unknown> } {
  /** 工具条目 */
  const entry = set[name] as
    | { description?: string; execute: (input: unknown) => Promise<unknown> }
    | undefined;
  expect(entry).toBeDefined();
  return entry as { description?: string; execute: (input: unknown) => Promise<unknown> };
}

/**
 * 构造放行审批替身
 * @returns jest 审批回调
 */
function createApprove(approved: boolean): jest.Mock {
  return jest.fn(async () => ({ approved, reason: 'mock-denied' }));
}

describe('壁纸域提示词', () => {
  it('注入壁纸助手身份与核心章节', () => {
    /** 提示词片段 */
    const fragment = resolveWallpaperDomainTurn({ featureType: 'wallpaper' })?.turn
      .systemPromptFragment;
    expect(fragment).toContain('You are Wallpaper Assistant');
    expect(fragment).toContain('<intro>');
    expect(fragment).toContain('<capability>');
    expect(fragment).toContain('<safety_rules>');
    expect(fragment).toContain('<output_rules>');
    expect(fragment).toContain('Default working language: **Chinese**');
  });

  it('提示词与壁纸助手正文逐字一致', () => {
    /** 既有壁纸助手提示词正文 */
    const source = fs.readFileSync(
      path.join(__dirname, '../../../agents/wallpaper/prompts/system_prompt.md'),
      'utf8',
    );
    expect(WALLPAPER_SYSTEM_PROMPT).toBe(source);
  });
});

describe('壁纸域特性判定', () => {
  it('仅 featureType=wallpaper 激活，其它特性返回 null', () => {
    expect(shouldActivateWallpaperDomain('wallpaper')).toBe(true);
    for (const featureType of ['app', 'terminal', 'browser', undefined] as const) {
      expect(shouldActivateWallpaperDomain(featureType)).toBe(false);
      expect(resolveWallpaperDomainTurn({ featureType })).toBeNull();
    }
    expect(resolveWallpaperDomainTurn({})).toBeNull();
    expect(resolveWallpaperDomainTurn({ featureType: 'wallpaper' })).not.toBeNull();
  });
});

describe('壁纸域只读门控（与终端域同一套判定）', () => {
  it('plan/ask/debug 整域不生效；agent/team/缺省生效', () => {
    for (const mode of ['plan', 'ask', 'debug'] as const) {
      expect(shouldRegisterWallpaperDomain(mode)).toBe(false);
      expect(resolveWallpaperDomainTurn({ featureType: 'wallpaper', composerMode: mode })).toBeNull();
    }
    for (const mode of ['agent', 'team', undefined] as const) {
      expect(shouldRegisterWallpaperDomain(mode)).toBe(true);
      expect(
        resolveWallpaperDomainTurn({
          featureType: 'wallpaper',
          ...(mode ? { composerMode: mode } : {}),
        }),
      ).not.toBeNull();
    }
  });
});

describe('壁纸域工具注册', () => {
  it('注册 5 个工具，键与实现声明名一一对应', async () => {
    /** 完整工具集 */
    const set = await buildWallpaperDomainToolSet({ approveWrite: createApprove(true) });
    expect(Object.keys(set).sort()).toEqual(
      [...EXPECTED_WRITE_KEYS, ...EXPECTED_READONLY_KEYS].sort(),
    );
  });

  it('工具描述与执行均取自既有实现', async () => {
    /** 完整工具集 */
    const set = await buildWallpaperDomainToolSet({ approveWrite: createApprove(true) });
    for (const [key, toolName] of [
      ['queryWallpaperList', 'queryWallpaperList'],
      ['get_wallpaper_settings', 'getWallpaperSettings'],
      ['switchWallpaper', 'switchWallpaper'],
      ['batch_add_wallpapers', 'batchAddWallpapers'],
      ['edit_wallpaper_setting', 'editWallpaperSetting'],
    ] as const) {
      /** 工具条目 */
      const entry = getEntry(set, key);
      expect(entry.description).toBe(`${MOCK_DESCRIPTION_PREFIX}${toolName}`);
      await expect(entry.execute({ sample: 1 })).resolves.toBe(`${toolName}-ok`);
    }
  });

  it('写类工具名判定覆盖 3 个实现声明名', () => {
    for (const key of EXPECTED_WRITE_KEYS) {
      expect(isWallpaperWriteToolName(key)).toBe(true);
    }
    for (const key of EXPECTED_READONLY_KEYS) {
      expect(isWallpaperWriteToolName(key)).toBe(false);
    }
  });
});

describe('壁纸域写类审批', () => {
  it('写类工具放行后才执行实现，审批入参携带工具名与调用参数', async () => {
    /** 审批替身 */
    const approveWrite = createApprove(true);
    /** 工具集 */
    const set = await buildWallpaperDomainToolSet({ approveWrite });
    await expect(getEntry(set, 'switchWallpaper').execute({ videoId: 7 })).resolves.toBe(
      'switchWallpaper-ok',
    );
    expect(approveWrite).toHaveBeenCalledWith('switchWallpaper', { videoId: 7 });
  });

  it('写类工具被拒绝时不执行实现并返回错误文案', async () => {
    /** 审批替身（拒绝） */
    const approveWrite = createApprove(false);
    /** 工具集 */
    const set = await buildWallpaperDomainToolSet({ approveWrite });
    /** 拒绝结果（带审批原因） */
    const result = await getEntry(set, 'batch_add_wallpapers').execute({ filePaths: ['a.png'] });
    expect(String(result)).toBe('error: mock-denied');
    expect(approveWrite).toHaveBeenCalledWith('batch_add_wallpapers', { filePaths: ['a.png'] });
    // info 审批回调未给原因时回落默认文案
    approveWrite.mockResolvedValueOnce({ approved: false });
    /** 无原因拒绝结果 */
    const fallback = await getEntry(set, 'batch_add_wallpapers').execute({ filePaths: ['b.png'] });
    expect(String(fallback)).toContain('用户未批准此次壁纸操作');
  });

  it('只读工具不触发审批', async () => {
    /** 审批替身 */
    const approveWrite = createApprove(false);
    /** 工具集 */
    const set = await buildWallpaperDomainToolSet({ approveWrite });
    await expect(getEntry(set, 'queryWallpaperList').execute({ page: 1 })).resolves.toBe(
      'queryWallpaperList-ok',
    );
    await expect(getEntry(set, 'get_wallpaper_settings').execute({})).resolves.toBe(
      'getWallpaperSettings-ok',
    );
    expect(approveWrite).not.toHaveBeenCalled();
  });
});

describe('退役隔离', () => {
  it('壁纸域模块不 import 旧 agents 目录', () => {
    /** 待核对文件（相对本用例目录） */
    const files = ['../wallpaperDomain.ts', '../wallpaper/prompts.ts', '../wallpaper/tools.ts'];
    for (const file of files) {
      expect(fs.readFileSync(path.join(__dirname, file), 'utf8')).not.toMatch(
        /from\s+['"][^'"]*agents\//,
      );
    }
  });
});
