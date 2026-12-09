/**
 * WacOS 动效令牌（默认主题：Tahoe / Liquid Glass）。
 *
 * 数值来自参考项目 `shell/src/anim.rs`、`shell/src/dock.rs`、`shell/src/launchpad.rs`、
 * `janelas/src/abrir.rs`、`janelas/src/ampliar.rs`、`comum/src/ctxmenu.rs`。
 * 注释中的 `文件:行` 指向 WacOS 源码位置。
 */
import type { Transition, Variants } from 'framer-motion';

/* ── 曲线 ──────────────────────────────────────────────────────────── */

/** 系统默认 ease = bezier(.25,.1,.25,1)（anim.rs:88-90） */
export const EASE = [0.25, 0.1, 0.25, 1] as const;
/** ease_in_out = bezier(.42,0,.58,1)（anim.rs:92-94） */
export const EASE_IO = [0.42, 0, 0.58, 1] as const;
/** ease_out = bezier(0,0,.58,1)（anim.rs:96-98） */
export const EASE_OUT = [0, 0, 0.58, 1] as const;
/** out_expo(t) = 1 - 2^(-10t) 的 CSS 近似（anim.rs:114-120） */
export const OUT_EXPO = [0.16, 1, 0.3, 1] as const;
/** 控制中心入场缩放 bezier(.2,.9,.3,1)（anim.rs:171） */
export const CC_SCALE = [0.2, 0.9, 0.3, 1] as const;
/** Tahoe 窗口关闭 bezier(.25,1,.5,1)（ampliar.rs:806） */
export const WIN_CLOSE = [0.25, 1, 0.5, 1] as const;
/** 菜单 / backdrop 淡出 cubic-bezier(.3,0,.6,1)（ctxmenu.rs:2063） */
export const FADE_MENU = [0.3, 0, 0.6, 1] as const;
/** 通知滑出 bezier(.4,0,.9,.6)（notificacoes.rs:1945） */
export const NOTIF_OUT = [0.4, 0, 0.9, 0.6] as const;
/** cubic-out 1-(1-t)^3（abrir.rs:51、missioncontrol.rs:153） */
export const CUBIC_OUT = [0.33, 1, 0.68, 1] as const;
/** 窗口移动 cubic ease_in_out（ampliar.rs:364-370） */
export const WIN_MOVE = [0.65, 0, 0.35, 1] as const;
/** smoothstep（genio.rs:134-137） */
export const SMOOTHSTEP = [0.45, 0, 0.55, 1] as const;

/* ── 弹簧 ──────────────────────────────────────────────────────────── */

/**
 * `spring(t, response, damping)` → framer-motion（mass = 1）。
 * w = 2π / response；stiffness = w²，damping = 2·ζ·w（anim.rs:100-110）。
 */
export const sp = (response: number, damping: number): Transition => {
  const w = (2 * Math.PI) / response;
  return { type: 'spring', stiffness: w * w, damping: 2 * damping * w, mass: 1 };
};

/** 临界阻尼 Spring（ω）：stiffness = ω²，damping = 2ω（anim.rs:233-289） */
export const omega = (w: number): Transition => ({
  type: 'spring',
  stiffness: w * w,
  damping: 2 * w,
  mass: 1,
});

/** spring(response, damping) 解析式，用于 JS 侧逐帧计算（anim.rs:100-110） */
export const springValue = (tSec: number, response: number, damping: number) => {
  if (tSec <= 0) return 0;
  const w = (2 * Math.PI) / response;
  if (damping >= 1) return 1 - (1 + w * tSec) * Math.exp(-w * tSec);
  const wd = w * Math.sqrt(1 - damping * damping);
  return (
    1 -
    Math.exp(-damping * w * tSec) *
      (Math.cos(wd * tSec) + ((damping * w) / wd) * Math.sin(wd * tSec))
  );
};

/** out_expo(t) = t>=1 ? 1 : 1 - 2^(-10t)（anim.rs:114-120） */
export const outExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** 常用弹簧预设（response, damping → 用途） */
export const SPRING = {
  /** 默认 spring_default（anim.rs:111-113） */
  default: sp(0.55, 0.825),
  /** 面板入场缩放 0.96→1（anim.rs:147） */
  panelIn: sp(0.3, 0.78),
  /** Tahoe 窗口打开 0.985→1（abrir.rs:56） */
  windowOpen: sp(0.2, 0.54),
  /** Launchpad 网格 1.10→1（launchpad.rs:144,999） */
  launchpad: sp(0.42, 0.86),
  /** Launchpad 翻页（launchpad.rs:255） */
  launchpadPage: sp(0.32, 0.9),
  /** 控制中心磁贴按压（central.rs:2265） */
  tilePress: sp(0.5, 0.85),
  /** 通知横幅入场 Tahoe（notificacoes.rs:2519） */
  banner: sp(0.24, 1.0),
  /** Dock 放大量 ω=28（dock.rs:430） */
  dockMagnify: omega(28),
  /** Dock 自动隐藏显隐 ω=19（dock.rs:442） */
  dockReveal: omega(19),
} as const;

/* ── 面板（Spotlight / 弹出面板 / 警报 / 控制中心以外的面板）────────── */

/**
 * Tahoe `panel_in`：fade ease_out 80ms + scale out_expo 300ms，0.98→1（anim.rs:140-144）。
 * `panel_out`：120ms，1 - ease_out，scale→0.98（anim.rs:157-161）。
 */
export const panelVariants: Variants = {
  closed: {
    opacity: 0,
    scale: 0.98,
    transition: { duration: 0.12, ease: EASE_OUT },
  },
  open: {
    opacity: 1,
    scale: 1,
    transition: {
      opacity: { duration: 0.08, ease: EASE_OUT },
      scale: { duration: 0.3, ease: OUT_EXPO },
    },
  },
};

/**
 * 控制中心 `cc_in`：fade ease_out 250ms + scale bezier(.2,.9,.3,1) 100ms，0.95→1；
 * `cc_out`：220ms，scale→0.88（anim.rs:167-180）。原点 (0.80·W, 0)。
 */
export const ccVariants: Variants = {
  closed: {
    opacity: 0,
    scale: 0.88,
    transition: { duration: 0.22, ease: EASE_IO },
  },
  open: {
    opacity: 1,
    scale: 1,
    transition: {
      opacity: { duration: 0.25, ease: EASE_OUT },
      scale: { duration: 0.1, ease: CC_SCALE },
    },
  },
};

/** 控制中心缩放原点：面板顶部、80% 宽度处（central.rs:2295-2296） */
export const CC_TRANSFORM_ORIGIN = '80% 0%';

/* ── 窗口 ──────────────────────────────────────────────────────────── */

/** Tahoe 窗口打开：170ms，scale 0.985→1 spring(0.20,0.54)，opacity u/0.5（abrir.rs:44,52-57） */
export const windowOpenVariants: Variants = {
  closed: { opacity: 0, scale: 0.985 },
  open: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.17, opacity: { duration: 0.085 }, scale: SPRING.windowOpen },
  },
};

/** Tahoe 窗口关闭：210ms，scale 1→0.98，bezier(.25,1,.5,1)（ampliar.rs:795-809） */
export const windowCloseTransition: Transition = { duration: 0.21, ease: WIN_CLOSE };

/** 窗口移动 300ms / 缩放 240ms（ampliar.rs:32,34） */
export const windowMoveTransition: Transition = { duration: 0.3, ease: WIN_MOVE };
export const windowZoomTransition: Transition = { duration: 0.24, ease: CUBIC_OUT };

/* ── Launchpad ─────────────────────────────────────────────────────── */

/**
 * Launchpad 打开：opacity 220ms ease + scale spring(0.42,0.86) 650ms，1.10→1；
 * 关闭：220ms ease_in_out，1.00→1.10（launchpad.rs:141-157）。
 */
export const launchpadVariants: Variants = {
  closed: { opacity: 0, scale: 1.1, transition: { duration: 0.22, ease: EASE_IO } },
  open: {
    opacity: 1,
    scale: 1,
    transition: { opacity: { duration: 0.22, ease: EASE }, scale: SPRING.launchpad },
  },
};

/* ── Dock ──────────────────────────────────────────────────────────── */

/** 图标出现 / 离开：槽宽 0↔1，300ms ease（dock.rs:211,513-531） */
export const dockSlotTransition: Transition = { duration: 0.3, ease: EASE };

/** 弹跳抛物线 4u(1-u)，周期 620ms（dock.rs:1454,1461-1467） */
export const DOCK_HOP_MS = 620;
export const dockHop = (ms: number) => {
  const u = (((ms % DOCK_HOP_MS) + DOCK_HOP_MS) % DOCK_HOP_MS) / DOCK_HOP_MS;
  return 4 * u * (1 - u);
};

/** 放大曲线：cos²（dock.rs:1426-1446） */
export const magCurve = (d: number) => {
  const k = Math.cos(Math.min(Math.abs(d), 1) * (Math.PI / 2));
  return k * k;
};

/** 放大量指数趋近：τ = 0.05s（dock.rs:3527-3530） */
export const DOCK_MAG_TAU = 0.05;

/* ── 菜单 ──────────────────────────────────────────────────────────── */

/** 右键菜单关闭淡出 160ms（ctxmenu.rs:156,2059-2096） */
export const menuOutTransition: Transition = { duration: 0.16, ease: FADE_MENU };

/** 子菜单：悬停 140ms 打开 / 离开 260ms 关闭（ctxmenu.rs:1693-1703） */
export const SUBMENU_OPEN_DELAY_MS = 140;
export const SUBMENU_CLOSE_DELAY_MS = 260;

/* ── 通用 ──────────────────────────────────────────────────────────── */

/** 桌面外壳入场（菜单栏 / 窗口 / Dock），沿用系统 ease */
export const shellFade = (offset: number) => ({
  initial: { opacity: 0, y: offset },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: offset },
  transition: { duration: 0.32, ease: EASE } as Transition,
});
