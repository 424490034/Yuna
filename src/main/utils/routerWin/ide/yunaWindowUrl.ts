// info async 独立窗口加载地址构造（纯函数，无 electron 依赖，便于单测）
// info 关键：projectPath 等打开参数必须落在 query（search 段）——
// info 渲染层 readYunaQueryText 先读 search 段再读 hash 段，hash 固定为路由 '#/yuna'

/** 窗口加载地址构造选项 */
export type YunaWindowUrlOptions = {
  /** 窗口唯一 id（写入 query yunaWinId，nodeServer 凭此定位窗口） */
  yunaWinId: string;
  /** 布局 surface（agent/editor/browser/terminal 窗口均有值） */
  surface?: string;
  /** 空白窗口标记 */
  blank?: boolean;
  /** 开机动画放行标记：本次应用运行仅首个 IDE 窗口为 '1' */
  bootAnim?: '1' | '0';
  /** 开机动画 query 参数名（由调用方传入，规避常量循环依赖） */
  bootAnimParam: string;
  /** 打开参数（projectPath / terminalWindow / startPage / filePath 等） */
  extraParams?: Record<string, string>;
  /** 页面 hash 路由；缺省为既有布局路由 /yuna */
  route?: string;
};

/**
 * 构造 async 窗口加载地址
 * @param baseUrl 页面基础地址（环境判断由调用方完成，本函数保持纯粹）
 * @param opts 窗口身份与打开参数
 */
export function buildYunaWindowUrl(baseUrl: string, opts: YunaWindowUrlOptions): string {
  const url = new URL(baseUrl);
  if (opts.blank) {
    url.searchParams.set('blank', '1');
  }
  if (opts.bootAnim) {
    url.searchParams.set(opts.bootAnimParam, opts.bootAnim);
  }
  if (opts.surface) {
    url.searchParams.set('surface', opts.surface);
  }
  url.searchParams.set('yunaWinId', opts.yunaWinId);
  for (const [key, value] of Object.entries(opts.extraParams ?? {})) {
    url.searchParams.set(key, value);
  }
  // 仅接受以斜杠开头的站内 hash 路由，异常值回退既有布局路由
  const route =
    typeof opts.route === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(opts.route)
      ? opts.route
      : '/yuna';
  url.hash = `#${route}`;
  return url.toString();
}
