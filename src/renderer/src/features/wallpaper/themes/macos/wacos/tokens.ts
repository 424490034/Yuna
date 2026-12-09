/**
 * WacOS 设计令牌（默认主题：Tahoe / Liquid Glass，对应 macOS 26）。
 *
 * 数值全部来自参考项目 `renzyxreal/WacOS`（Rust 原生壳），单位为 pt，
 * 在 100% 缩放下 1pt = 1px。注释中的 `文件:行` 指向 WacOS 源码位置。
 * 约定：`tile` 相关项是 Dock 图标尺寸的比例，需乘以当前 tile。
 */

/** 菜单栏（shell/src/menubar.rs、barra/src/desenho.rs） */
export const MENU_BAR = {
  /** Tahoe 栏高 30pt（menubar.rs:57,78-86） */
  height: 30,
  /** 竖排菜单栏宽度（参考项目无竖排，沿用现有布局） */
  verticalWidth: 72,
  fontSize: 13.5, // desenho.rs:103
  fontWeight: 500,
  appNameWeight: 700,
  iconFontSize: 14,
  badgeFontSize: 10,
  /** 左侧起始 x（menubar.rs:1467） */
  leftX: 10,
  /** 右侧起始：r = ww - 10（menubar.rs:1500） */
  rightEdge: 10,
  /** logo 命中宽 / 字形盒（menubar.rs:1468-1481） */
  logo: { hitW: 34, glyph: 14 },
  /** 菜单项宽 = textW + 20，文字左缘 x + 10（menubar.rs:1838,1844） */
  item: { padX: 10, widthExtra: 20 },
  /** 状态图标侧距 pad()（menubar.rs:88-94） */
  statusPad: 8,
  /** 时钟左右内边距 = 2 × pad（menubar.rs:1531） */
  clockPadX: 16,
  /**
   * Tahoe 高亮胶囊：(left+1, 2, right-1, hh-2)，半径 (hh-4)/2，
   * 填充 暗 白0.24 / 亮 白0.55，描边 0.8px 白0.18/0.45（menubar.rs:1430-1450）
   */
  highlight: {
    insetX: 1,
    insetY: 2,
    radius: (barHeight: number) => (barHeight - 4) / 2,
    stroke: 0.8,
  },
  /** 同一标题 400ms 内再次点击只关闭不重开（menubar.rs:2280-2283） */
  sameTitleCloseMs: 400,
} as const;

/** Dock（shell/src/dock.rs） */
export const DOCK = {
  /** tile = 图标尺寸，默认 48，夹在 16..128（dock.rs:375,3663） */
  tile: { small: 40, medium: 48, large: 64 } as Record<string, number>,
  /** 放大上限与 tile 的比值：128 / 48（dock.rs:375,395） */
  largeRatio: 128 / 48,
  largeMax: 256,
  /** 全部 × tile（dock.rs:470-498） */
  ratios: {
    padTop: 0.156,
    padBottom: 0.148,
    padX: 0.125,
    sepW: 0.484,
    slot: 1.0625,
    radius: 0.4,
    margin: 0.1,
    /** 分隔线高 = tile × 0.93（dock.rs:2274-2281） */
    sepHeight: 0.93,
    /** 运行指示点半径 = max(tile × 0.028, 1.25)（dock.rs:2424-2459） */
    indicatorR: 0.028,
    /** 指示点圆心距底板底边（dock.rs:2424-2459） */
    indicatorY: 0.088,
    /** 短横样式半宽（dock.rs:2452-2454） */
    dashHalfW: 0.16,
  },
  indicator: { minR: 1.25, dashHeightFactor: 0.8 },
  /** 标签（tooltip）：宽 textW + 22，高 26，圆角 6，指针 7（dock.rs:2005-2038） */
  label: { height: 26, padX: 11, radius: 6, gap: 14, pointer: 7, fontSize: 13 },
  /** 放大影响半径（Tahoe 3.5 槽，dock.rs:899） */
  magnify: { reachSlots: 3.5, sepScale: 40 / 31 },
  anim: { slotMs: 300, poofMs: 420, hopMs: 620 },
  /** 弹跳幅度（× tile）：启动 0.5 / 提醒 0.65 / nudge 0.45（dock.rs:1453-1489） */
  hopAmp: { launch: 0.5, attention: 0.65, nudge: 0.45 },
  /** 拖拽阈值 6px，拖出判定 y < bg.top - tile × 1.2（dock.rs:3287,3293） */
  drag: { thresholdPx: 6, outFactor: 1.2 },
  /** 角标（dock.rs:1960-1979） */
  badge: { d: 0.44, overRight: 0.13, overTop: 0.1, font: 0.6, color: 'rgb(255,59,48)' },
} as const;

/** 窗口 chrome（janelas/src/mj1.rs、comum/src/semaforo.rs） */
export const WINDOW = {
  /** Tahoe 窗口圆角 26pt（tahoe.rs:430-436）；参考项目自绘栏用 16 */
  radius: 26,
  /** 交通灯：Tahoe 标准 first 16 / pitch 23 / r 7（mj1.rs:897-899） */
  trafficLights: {
    first: 16,
    pitch: 23,
    r: 7,
    /** 命中容差 |dx| ≤ 9、|dy| ≤ 8（mj1.rs:1599-1606） */
    hit: { dx: 9, dy: 8 },
    colors: {
      close: 'rgb(255,95,87)',
      minimize: 'rgb(254,188,46)',
      zoom: 'rgb(40,200,64)',
    },
    glyph: {
      red: 'rgb(77,0,0)',
      yellow: 'rgb(153,87,0)',
      green: 'rgb(0,101,0)',
      ink: 'rgba(0,0,0,0.55)',
      close: 2.6,
      bar: 3.2,
      width: 1.2,
    },
    ring: { color: 'rgba(0,0,0,0.12)', inset: 0.25, width: 0.5 },
  },
  title: { fontSize: 13, weight: 600, insetX: 80 },
  /** Tahoe 阴影：暗激活 σ19.5/0.69/dy18，亮激活 σ20/0.43/dy17（tahoe.rs:761） */
  shadow: {
    darkActive: { sigma: 19.5, alpha: 0.69, dy: 18 },
    lightActive: { sigma: 20, alpha: 0.43, dy: 17 },
    darkInactive: { sigma: 16, alpha: 0.62, dy: 12 },
    lightInactive: { sigma: 15, alpha: 0.42, dy: 10 },
  },
} as const;

/** 菜单 / 右键菜单（comum/src/ctxmenu.rs） */
export const MENU = {
  /** Tahoe：item_h 24、sep_h 11、pad_y 5、inset 5（ctxmenu.rs:867-898） */
  itemH: 24,
  sepH: 11,
  headerH: 20,
  padY: 5,
  inset: 5,
  /** 高亮圆角 Tahoe 8（ctxmenu.rs:908-916） */
  hotRadius: 8,
  /** 菜单卡片圆角 12（ctxmenu.rs:918-924） */
  cardRadius: 12,
  width: { min: 190, max: 380 },
  font: { label: 13, header: 11 },
  /** 文字左缘：无图标 14 / 有勾选 26 / 有图标 33（ctxmenu.rs:864,1386-1402） */
  textLeft: { none: 14, check: 26, icon: 33 },
  /** 文字右缘：有子菜单 34，否则 14（ctxmenu.rs:1403-1409） */
  textRight: { sub: 34, none: 14 },
  iconCx: 22.5,
  shortcutGap: 28,
  /** 勾选 ✓：起点 inset+7，两段 (0,0)→(3.5,3.5)→(10,-4)，线宽 1.6（ctxmenu.rs:1959-1963） */
  check: { x: 7, w: 1.6 },
  /** 子菜单箭头 ›：x = ww - inset - 12，±4 折线，线宽 1.5（ctxmenu.rs:1964-1969） */
  subArrow: { fromRight: 12, size: 4, w: 1.5 },
  /** 子菜单：x = parent.right - 3，top = item_top - pad_y（ctxmenu.rs:1490-1499） */
  submenu: { offsetX: -3, openDelayMs: 140, closeDelayMs: 260 },
  /** 根菜单锚点 (x+1, y+1)（ctxmenu.rs:1475-1481） */
  root: { offsetX: 1, offsetY: 1 },
  /** 关闭淡出 160ms（ctxmenu.rs:156,2059-2096） */
  fadeOutMs: 160,
  /** 菜单项 hover 无淡入（ctxmenu.rs:1686-1687） */
  accent: 'rgb(0,99,224)',
} as const;

/** 控制中心（shell/src/central.rs） */
export const CONTROL_CENTER = {
  width: 308,
  margin: 8,
  gap: 12,
  cell: 64,
  cols: 4,
  rowH: 64,
  /** Tahoe 面板圆角 26（central.rs:465-473） */
  radius: 26,
  tileRadius: { button: 27, nowPlaying: 28, wide: 18, default: 24 },
  /** 开关：KN_W 20 / KN_H 16 / KN_LENS 1.25（central.rs:76-78） */
  knob: { w: 20, h: 16, radius: 8, pressedScale: 1.25 },
  slider: { trackH: 5, trackRadius: 2.5, cy: 43, leadIcon: 13, trailIcon: 16 },
  font: { title: 13, titleWeight: 600, sub: 11, tile: 11, detailTitle: 16, detailRow: 13 },
} as const;

/** Launchpad（shell/src/launchpad.rs） */
export const LAUNCHPAD = {
  cols: 7,
  rows: 5,
  perPage: 35,
  baseH: 1080,
  colPitch: 216,
  rowPitch: 166,
  icon: 108,
  firstRowY: 178,
  labelTop: 57,
  labelH: 20,
  labelFont: 14,
  /** Tahoe 搜索框 480×40，radius = h/2（launchpad.rs:858-863,1034-1036） */
  search: { w: 480, h: 40, y: 24 },
  dots: { y: 930, r: 4, pitch: 24 },
  veil: 'rgba(0,0,0,0.22)',
} as const;

/** 弹出面板通用（shell/src/anim.rs、alertas.rs） */
export const PANEL = {
  radius: 26,
  /** 警报 / 弹出面板阴影：σ22、dy12、alpha 暗 0.55 / 亮 0.30（alertas.rs:700-744） */
  shadow: { sigma: 22, dy: 12, alphaDark: 0.55, alphaLight: 0.3 },
} as const;

/** 标准控件（apps/ajustes/src/main.rs） */
export const CONTROLS = {
  /** Tahoe 开关：track 36×16 radius 8，knob 20×12 radius 6（main.rs:1133-1189） */
  toggle: {
    w: 36,
    h: 16,
    radius: 8,
    knobW: 20,
    knobH: 12,
    inset: 2,
    spring: { response: 0.44, damping: 0.74 },
  },
  slider: { trackH: 4, maxW: 240, rightInset: 12 },
  /** Tahoe 胶囊按钮：高 24，宽 max(text+28, 60)，radius h/2（main.rs:1202-1259） */
  button: { h: 24, padX: 28, minW: 60 },
  /** 列表行高 42（main.rs:1091-1130） */
  row: { h: 42, padX: 10, icon: 22, iconGap: 32, separatorInset: 10 },
  /** 分组卡片圆角 11，组间距 11（main.rs:2385-2427） */
  group: { radius: 11, gap: 11, titleH: 18 },
  /** 输入框：高 28，Tahoe 胶囊 radius 14，focus ring accent@.55 3px outset 1.5（main.rs:1656-1696） */
  field: { h: 28, radius: 14, focusRing: { width: 3, outset: 1.5, alpha: 0.55 } },
  font: { body: 13, small: 11, bold: 13, title: 15, glyph: 14, glyphSmall: 11.5 },
} as const;

/** 字体族解析顺序（comum/src/app2d.rs:142-154） */
export const FONT_UI =
  '"SF Pro Text", "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
export const FONT_DISPLAY =
  '"SF Pro Display", "SF Pro Text", "Inter", "Segoe UI", system-ui, sans-serif';

/** 强调色（shell/src/ui.rs:1046-1052） */
export const ACCENTS = {
  blue: '#007AFF',
  purple: '#953D96',
  pink: '#F74F9E',
  red: '#E0383E',
  orange: '#F7821B',
  yellow: '#FCB827',
  green: '#62BA46',
  graphite: '#8C8C8C',
  lavender: '#98A8D9',
} as const;

/** 由 tile 推导 Dock 几何（dock.rs:470-498） */
export const getDockMetrics = (tile: number) => {
  const r = DOCK.ratios;
  return {
    tile,
    padTop: tile * r.padTop,
    padBottom: tile * r.padBottom,
    padX: tile * r.padX,
    sepW: tile * r.sepW,
    slot: tile * r.slot,
    radius: tile * r.radius,
    margin: tile * r.margin,
    sepHeight: tile * r.sepHeight,
    indicatorR: Math.max(tile * r.indicatorR, DOCK.indicator.minR),
    indicatorY: tile * r.indicatorY,
    /** 底板总高 = tile + padTop + padBottom */
    plateHeight: tile + tile * r.padTop + tile * r.padBottom,
  };
};
