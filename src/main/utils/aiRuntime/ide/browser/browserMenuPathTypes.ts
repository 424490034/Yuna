// info 菜单路径公共类型：展开器、隐藏菜单项、扫描结果与点选入参
// info 只声明契约，页内扫描与点选实现见 browserMenuPath

/** 展开下一级菜单的菜单项 */
export interface MenuOpener {
  /** MENU_TAG_ATTRIBUTE 值：tN */
  tag: string;
  label: string;
  /** 点击展开而非导航：按钮、javascript:/# 链接、展开控件 */
  click: boolean;
}

/** 关闭的菜单隐藏的菜单项及其展开方式 */
export interface HiddenMenuItem {
  /** MENU_TAG_ATTRIBUTE 值：hN */
  tag: string;
  role: string;
  label: string;
  /** 原样 href（含 javascript:void(0)） */
  url?: string;
  /** 其上方菜单项、标题与命名区域（由外到内） */
  path: string[];
  /** 依次悬停/点击的展开项（由外到内） */
  reveal: MenuOpener[];
}

/** 扫描结果：单元素层级路径，或页面隐藏菜单项 */
export interface MenuScan {
  path: string[];
  items: HiddenMenuItem[];
}

/** 扫描目标：单元素层级路径，或页面全部隐藏菜单项 */
export interface MenuScanOptions {
  /** 元素选择器；缺省扫描页面隐藏菜单项 */
  selector?: string;
}

/** 菜单点选目标 */
export interface MenuClickOptions {
  /** 隐藏菜单项的 tag（hN） */
  tag?: string;
  /** 目标层级路径（由外到内） */
  path?: string[];
  /** 单步点击/悬停超时 */
  timeoutMs?: number;
}
