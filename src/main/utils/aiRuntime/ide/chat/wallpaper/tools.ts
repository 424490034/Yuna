/**
 * wallpaper/tools — 壁纸域工具集（查询 / 切换 / 批量添加 / 设置读取与修改）。
 *
 * 5 个工具一律复用既有实现（ai/tools/wallpaper/*），本模块只做 ide 工具集适配；
 * 实现以动态导入加载，写类工具执行前必须经审批回调，禁止静默放行。
 */

import { tool as aiTool } from 'ai';
import { resolveToolInputSchema } from '../../../../ai/tools/_shared/schemaResolver';
import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';

/** ide 侧壁纸工具条目类型（入参按通用记录处理，校验由 ai 包按实现 schema 完成） */
type WallpaperIdeTool = AnyAgentTool<Record<string, unknown>>;

/** 壁纸工具键（与 ai/tools/wallpaper 下的实现文件同名） */
export type WallpaperToolKey =
  | 'queryWallpaperList'
  | 'getWallpaperSettings'
  | 'switchWallpaper'
  | 'batchAddWallpapers'
  | 'editWallpaperSetting';

/** 只读工具键（查询列表 / 读取设置，无需审批） */
export const WALLPAPER_READONLY_TOOL_KEYS: readonly WallpaperToolKey[] = [
  'queryWallpaperList',
  'getWallpaperSettings',
];

/** 写类工具键（切换 / 批量添加 / 修改设置，执行前必须审批） */
export const WALLPAPER_WRITE_TOOL_KEYS: readonly WallpaperToolKey[] = [
  'switchWallpaper',
  'batchAddWallpapers',
  'editWallpaperSetting',
];

/** 写类工具的注册名（与各实现 name 字段一致，审批门据此识别） */
export const WALLPAPER_WRITE_TOOL_NAMES: readonly string[] = [
  'switchWallpaper',
  'batch_add_wallpapers',
  'edit_wallpaper_setting',
];

/**
 * 判定工具名是否为壁纸写类工具
 * @param toolName 工具注册名
 */
export function isWallpaperWriteToolName(toolName: string): boolean {
  return WALLPAPER_WRITE_TOOL_NAMES.includes(toolName);
}

/** 写类工具审批结果 */
export interface WallpaperWriteApproval {
  /** 是否放行 */
  approved: boolean;
  /** 拒绝原因（审批卡/规则给出的文案） */
  reason?: string;
}

/**
 * 工具键 → 既有实现加载器
 * 键名与实现文件一一对应；动态导入避免静态依赖壁纸库/桌面窗口模块。
 */
const WALLPAPER_TOOL_LOADERS: Record<WallpaperToolKey, () => Promise<WallpaperIdeTool>> = {
  queryWallpaperList: async () =>
    (await import('../../../../ai/tools/wallpaper/queryWallpaperList'))
      .queryWallpaperList as unknown as WallpaperIdeTool,
  getWallpaperSettings: async () =>
    (await import('../../../../ai/tools/wallpaper/getWallpaperSettings'))
      .getWallpaperSettings as unknown as WallpaperIdeTool,
  switchWallpaper: async () =>
    (await import('../../../../ai/tools/wallpaper/switchWallpaper'))
      .switchWallpaper as unknown as WallpaperIdeTool,
  batchAddWallpapers: async () =>
    (await import('../../../../ai/tools/wallpaper/batchAddWallpapers'))
      .batchAddWallpapers as unknown as WallpaperIdeTool,
  editWallpaperSetting: async () =>
    (await import('../../../../ai/tools/wallpaper/editWallpaperSetting'))
      .editWallpaperSetting as unknown as WallpaperIdeTool,
};

/**
 * 将既有壁纸工具适配为 ide 工具条目
 * 描述、参数 schema 与执行逻辑全部取自实现；写类工具执行前先过审批回调。
 * @param source 既有壁纸工具实现
 * @param needsApproval 是否为写类工具（需要审批）
 * @param approveWrite 审批回调（写类工具必填；放行后才执行实现）
 */
function toIdeWallpaperTool(
  source: WallpaperIdeTool,
  needsApproval: boolean,
  approveWrite: (toolName: string, args: Record<string, unknown>) => Promise<WallpaperWriteApproval>,
) {
  return aiTool({
    description: source.description,
    inputSchema: resolveToolInputSchema(source.parameters) as Parameters<
      typeof aiTool
    >[0]['inputSchema'],
    execute: async (input: Record<string, unknown>): Promise<unknown> => {
      if (needsApproval) {
        /** 写类工具审批结果（拒绝即终止，不触达实现） */
        const decision = await approveWrite(source.name, input);
        if (!decision.approved) {
          return `error: ${decision.reason || `用户未批准此次壁纸操作（${source.name}）。`}`;
        }
      }
      return source.execute(input);
    },
  });
}

/**
 * 构造壁纸域工具集
 * @param options 审批配置
 * @param options.approveWrite 写类工具审批回调（必须提供，缺失即拒绝执行）
 * @returns 待并入 ide 工具集的工具条目（键取实现的 name 字段）
 */
export async function buildWallpaperDomainToolSet(options: {
  approveWrite: (toolName: string, args: Record<string, unknown>) => Promise<WallpaperWriteApproval>;
}): Promise<Record<string, unknown>> {
  /** 待并入 ide 工具集的条目 */
  const set: Record<string, unknown> = {};
  /** 全部工具键（只读 + 写类） */
  const keys: readonly WallpaperToolKey[] = [
    ...WALLPAPER_READONLY_TOOL_KEYS,
    ...WALLPAPER_WRITE_TOOL_KEYS,
  ];
  for (const key of keys) {
    /** 既有实现（唯一执行来源） */
    const source = await WALLPAPER_TOOL_LOADERS[key]();
    set[source.name] = toIdeWallpaperTool(
      source,
      WALLPAPER_WRITE_TOOL_KEYS.includes(key),
      options.approveWrite,
    );
  }
  return set;
}
