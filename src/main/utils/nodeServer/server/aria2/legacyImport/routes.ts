/** 旧版任务迁移接口路由 */
export const LEGACY_IMPORT_ROUTES = {
  /** 识别候选来源 */
  detect: '/aria2/legacy-import/detect',
  /** 添加已授权来源 */
  addSource: '/aria2/legacy-import/add-source',
  /** 扫描来源生成预览 */
  scan: '/aria2/legacy-import/scan',
  /** 提交迁移 */
  commit: '/aria2/legacy-import/commit',
  /** 查询迁移报告 */
  report: '/aria2/legacy-import/report',
  /** 取消迁移 */
  cancel: '/aria2/legacy-import/cancel',
  /** 激活已导入任务 */
  activate: '/aria2/legacy-import/activate',
} as const;

/** 旧版任务迁移路由键 */
export type LegacyImportRouteKey =
  (typeof LEGACY_IMPORT_ROUTES)[keyof typeof LEGACY_IMPORT_ROUTES];

/** 待注册路由列表 */
export const LEGACY_IMPORT_ROUTE_PATHS: string[] = Object.values(
  LEGACY_IMPORT_ROUTES,
);
