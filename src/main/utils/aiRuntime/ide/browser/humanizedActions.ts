// info 把 Playwright 的原始动作包装成"看起来像人在操作"的版本
// info 流程（以 click 为例）：
// info   1. 解析 locator → 拿到目标元素的视口坐标
// info   2. 在页面侧调用 __yunaAiCursor.moveTo() 让虚拟光标缓动到目标点
// info   3. 短暂 hover（思考停顿），同时显示一行说明 label
// info   4. 在页面侧调用 __yunaAiCursor.click() 触发按压 + 涟漪动画
// info   5. 用 Playwright page.mouse.click() 真实派发点击事件
// info 输入文本时按字符之间随机间隔来模拟人手速度，期间向光标 HUD 推送按键胶囊

import type { Locator, Page } from "playwright-core";

/** 拟人化鼠标动作选项 */
export type HumanActionOptions = {
  /** 光标旁展示的说明文案 */
  label?: string;
  /** hover 停留时长（毫秒） */
  hoverDelayMs?: number;
  /** 光标移动时长（毫秒） */
  moveDurationMs?: number;
};

/** 拟人化输入选项 */
export type HumanTypeOptions = HumanActionOptions & {
  /** 每字符最小间隔（毫秒） */
  minPerCharMs?: number;
  /** 每字符最大间隔（毫秒） */
  maxPerCharMs?: number;
  /** 输入前是否清空已有内容 */
  clearFirst?: boolean;
};

/** 生成 [min, max) 区间随机数 */
function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** 在页面侧显示光标说明 label（页面跳转中静默忽略） */
async function safeShowLabel(page: Page, text: string | undefined, durationMs: number): Promise<void> {
  if (!text) {
    return;
  }
  try {
    await page.evaluate(
      ({ t, d }) => {
        const api = (window as unknown as { __yunaAiCursor?: { label: (t: string, d?: number) => void } })
          .__yunaAiCursor;
        if (api && typeof api.label === "function") {
          api.label(t, d);
        }
      },
      { t: text, d: durationMs },
    );
  } catch {
    /* 页面已跳转 —— 忽略 */
  }
}

/** 驱动页面侧虚拟光标缓动移动到目标点（纯装饰，失败忽略） */
async function ensureCursorAt(page: Page, x: number, y: number, durationMs: number): Promise<void> {
  try {
    await page.evaluate(
      ({ x, y, d }) => {
        const api = (window as unknown as {
          __yunaAiCursor?: {
            moveTo: (x: number, y: number, d: number) => Promise<void>;
            show: () => void;
          };
        }).__yunaAiCursor;
        if (!api) {
          return Promise.resolve();
        }
        api.show();
        return api.moveTo(x, y, d);
      },
      { x, y, d: durationMs },
    );
  } catch {
    /* 光标仅作展示 —— 忽略 */
  }
}

/** 触发页面侧光标按压 + 涟漪动画（纯装饰，失败忽略） */
async function triggerCursorClick(page: Page, x: number, y: number): Promise<void> {
  try {
    await page.evaluate(
      ({ x, y }) => {
        const api = (window as unknown as {
          __yunaAiCursor?: { click: (x: number, y: number) => Promise<void> };
        }).__yunaAiCursor;
        if (api && typeof api.click === "function") {
          return api.click(x, y);
        }
        return Promise.resolve();
      },
      { x, y },
    );
  } catch {
    /* 忽略 */
  }
}

/** 向页面侧光标 HUD 推送按键胶囊（纯装饰，失败忽略） */
async function pushKeyToHud(page: Page, label: string): Promise<void> {
  try {
    await page.evaluate((l) => {
      const api = (window as unknown as { __yunaAiCursor?: { key: (l: string) => void } })
        .__yunaAiCursor;
      if (api && typeof api.key === "function") {
        api.key(l);
      }
    }, label);
  } catch {
    /* 装饰性 —— 忽略 */
  }
}

/**
 * 计算目标元素视口中心坐标（带人手抖动偏移）
 * Playwright 的 boundingBox 已是视口坐标（CSS px）
 */
async function locatorViewportCenter(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox({ timeout: 10_000 });
  if (!box) {
    throw new Error("目标元素不可见，无法获取定位框（boundingBox）。");
  }
  const cx = box.x + box.width / 2 + rand(-Math.min(box.width / 6, 6), Math.min(box.width / 6, 6));
  const cy = box.y + box.height / 2 + rand(-Math.min(box.height / 6, 4), Math.min(box.height / 6, 4));
  return { x: cx, y: cy };
}

/**
 * 拟人化点击：光标缓动 → hover 停顿 → 按压涟漪 → 真实鼠标事件
 * @returns 实际点击的视口坐标
 */
export async function humanClick(
  page: Page,
  locator: Locator,
  options: HumanActionOptions = {},
): Promise<{ x: number; y: number }> {
  await locator.waitFor({ state: "visible", timeout: 15_000 });
  await locator.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {});
  const { x, y } = await locatorViewportCenter(locator);
  const moveDur = options.moveDurationMs ?? Math.round(rand(280, 520));
  const hoverDur = options.hoverDelayMs ?? Math.round(rand(120, 260));
  await safeShowLabel(page, options.label, moveDur + hoverDur + 600);
  await ensureCursorAt(page, x, y, moveDur);
  await page.waitForTimeout(hoverDur);
  await triggerCursorClick(page, x, y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(rand(40, 90));
  await page.mouse.up();
  return { x, y };
}

/**
 * 拟人化悬停：光标缓动到目标点后移动真实鼠标
 * @returns 悬停的视口坐标
 */
export async function humanHover(
  page: Page,
  locator: Locator,
  options: HumanActionOptions = {},
): Promise<{ x: number; y: number }> {
  await locator.waitFor({ state: "visible", timeout: 15_000 });
  await locator.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {});
  const { x, y } = await locatorViewportCenter(locator);
  const moveDur = options.moveDurationMs ?? Math.round(rand(260, 500));
  await safeShowLabel(page, options.label, moveDur + 800);
  await ensureCursorAt(page, x, y, moveDur);
  await page.mouse.move(x, y);
  return { x, y };
}

/**
 * 拟人化输入：先拟人化点击聚焦，按字符随机间隔输入（输入前默认全选删除清空）
 */
export async function humanType(
  page: Page,
  locator: Locator,
  text: string,
  options: HumanTypeOptions = {},
): Promise<void> {
  await humanClick(page, locator, { label: options.label, moveDurationMs: options.moveDurationMs });
  if (options.clearFirst !== false) {
    // 全选 + 删除，跨平台兼容
    const isMac = process.platform === "darwin";
    await page.keyboard.press(isMac ? "Meta+A" : "Control+A");
    await page.keyboard.press("Delete");
  }
  const minMs = options.minPerCharMs ?? 60;
  const maxMs = options.maxPerCharMs ?? 160;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    await page.keyboard.type(ch, { delay: 0 });
    await pushKeyToHud(page, ch);
    await page.waitForTimeout(rand(minMs, maxMs));
  }
}

/**
 * 拟人化按键：显示按键胶囊 HUD 后派发真实按键
 */
export async function humanPressKey(
  page: Page,
  key: string,
  options: { label?: string } = {},
): Promise<void> {
  await safeShowLabel(page, options.label, 1200);
  await pushKeyToHud(page, key);
  await page.waitForTimeout(rand(60, 140));
  await page.keyboard.press(key);
}

/**
 * 拟人化滚动：按固定步长分步滚动（模拟滚轮节奏）
 */
export async function humanScroll(
  page: Page,
  deltaY: number,
  options: { stepPx?: number; stepDelayMs?: number } = {},
): Promise<void> {
  const step = options.stepPx ?? 120;
  const delay = options.stepDelayMs ?? 30;
  const steps = Math.max(1, Math.round(Math.abs(deltaY) / step));
  const sign = deltaY < 0 ? -1 : 1;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, sign * step);
    await page.waitForTimeout(delay);
  }
}
