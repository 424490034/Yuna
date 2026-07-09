/**
 * DOM 动作分发器 — F41 自维护（基于 AutoPilot v2 dom-tool 改造）。
 *
 * 与原 dom-tool.ts 的差异：
 * - 去掉 @sinclair/typebox 的 schema 定义（RPC 入参用普通 Record）
 * - 去掉 ToolDefinition 包装，导出独立的 dispatchDomAction 函数
 * - action 由独立参数传入（不再从 params.action 解析）
 *
 * 底层能力完全复用 helpers/base 与 helpers/actions（与 dom-tool 共享同一套实现），
 * 包含 click 的 retarget / stable / hit-target / click-signal 校验、fill 的 slider
 * 特化与 nearby 推断、select_option 的原生 + 自定义下拉双策略等经过验证的逻辑。
 *
 * 运行环境：浏览器 Content Script（由 RPC IIFE 注入后调用，直接访问 DOM）。
 */
import type { ToolCallResult } from "../../core/shared/tool-registry.js";
import { resolveSelector } from "../helpers/base/resolve-selector.js";
import { sleep, dispatchClickEvents, dispatchHoverEvents, dispatchInputEvents, setNativeValue, selectText } from "../helpers/base/event-dispatch.js";
import { splitKeyCombo, resolveKeyCode, executePress } from "../helpers/base/keyboard.js";
import { checkElementStable, scrollIntoViewIfNeeded, checkHitTarget, describeElement, ensureActionable, validateClickSignal } from "../helpers/base/actionability.js";
import { forceHoverStyles, cleanupHoverStyles } from "../helpers/base/hover-force.js";
import { retarget, getChecked, resolveCheckableTarget, resolvePointerActionTarget, resolveFormItemControlTarget } from "../helpers/actions/retarget.js";
import { executeFillOnResolvedTarget, guessNearbyFillTarget, findAssociatedSliderInput } from "../helpers/actions/fill-helpers.js";
import { findVisibleOptionByText, waitForDropdownPopup } from "../helpers/actions/dropdown-helpers.js";

// ─── 常量 ───

/** 默认元素查找等待时长（ms） */
const DEFAULT_WAIT_MS = 1200;

// ─── 基础工具 ───

/** 查询元素：基于共享 resolveSelector，包装错误消息 */
function queryElement(selector: string): Element | string {
  try {
    const el = resolveSelector(selector);
    if (!el) return `未找到匹配 "${selector}" 的元素`;
    return el;
  } catch {
    return `选择器语法错误: ${selector}`;
  }
}

/** 轮询等待元素出现 */
async function waitForElement(selector: string, timeoutMs: number): Promise<Element | string | null> {
  const start = Date.now();
  while (Date.now() - start <= timeoutMs) {
    const r = queryElement(selector);
    if (typeof r !== "string") return r;
    if (r.startsWith("选择器语法错误")) return r;
    await sleep(100);
  }
  return null;
}

/** 解析等待时长：优先 waitMs，其次 waitSeconds，最终回退默认值 */
function resolveWaitMs(params: Record<string, unknown>): number {
  const waitMs = params.waitMs;
  if (typeof waitMs === "number" && Number.isFinite(waitMs)) return Math.max(0, Math.floor(waitMs));
  const waitSeconds = params.waitSeconds;
  if (typeof waitSeconds === "number" && Number.isFinite(waitSeconds)) return Math.max(0, Math.floor(waitSeconds * 1000));
  return DEFAULT_WAIT_MS;
}

/**
 * 执行 DOM 动作 — 复刻 dom-tool.ts 的 execute 主体逻辑。
 *
 * @param action  动作名（click/fill/select_option/clear/check/uncheck/type/focus/hover/scroll/press/get_text/get_attr/set_attr/add_class/remove_class）
 * @param params  动作参数（selector 必填，其余按 action 不同：value/key/label/index/attribute/className/clickCount/deltaY/deltaX/steps/waitMs/waitSeconds/force）
 * @returns 工具执行结果（content + 可选 details）
 */
export async function dispatchDomAction(
  action: string,
  params: Record<string, unknown>,
): Promise<ToolCallResult> {
  const selector = params.selector as string;
  const waitMs = resolveWaitMs(params);
  const force = params.force === true;

  if (!selector) return { content: "缺少 selector 参数" };

  // ── 元素查找 ──
  let el: Element;
  if (waitMs > 0) {
    const found = await waitForElement(selector, waitMs);
    if (typeof found === "string") return { content: found, details: { error: true, code: "INVALID_SELECTOR", action, selector } };
    if (!found) return { content: `未找到匹配 "${selector}" 的元素`, details: { error: true, code: "ELEMENT_NOT_FOUND", action, selector, waitMs } };
    el = found;
  } else {
    const r = queryElement(selector);
    if (typeof r === "string") return { content: r, details: { error: true, code: r.startsWith("未找到") ? "ELEMENT_NOT_FOUND" : "INVALID_SELECTOR", action, selector, waitMs } };
    el = r;
  }

  // check/uncheck 归一化
  if (action === "check" || action === "uncheck") {
    el = resolveCheckableTarget(el);
  }

  const actionabilityTarget =
    action === "click" || action === "check" || action === "uncheck"
      ? resolvePointerActionTarget(resolveFormItemControlTarget(el))
      : el;

  try {
    // 非 hover action 时清理上一次的 force hover
    if (action !== "hover") cleanupHoverStyles();

    // actionability（force / 只读动作跳过）
    const checkResult = ensureActionable(actionabilityTarget, action, selector, force);
    if (checkResult) return checkResult;

    switch (action) {
      // ─── click ───
      case "click": {
        const target = resolvePointerActionTarget(resolveFormItemControlTarget(retarget(el, force ? "none" : "button-link")));
        const clickCount = typeof params.clickCount === "number" ? params.clickCount : 1;

        // 点击信号校验：阻止点击仅有 blur/focus 监听器的元素
        if (!force) {
          const noSignal = validateClickSignal(target, selector, action);
          if (noSignal) return noSignal;
        }

        // option 元素自动写回 select
        if (target instanceof HTMLOptionElement) {
          const parent = target.parentElement;
          if (parent instanceof HTMLSelectElement) {
            parent.focus(); parent.value = target.value;
            dispatchInputEvents(parent);
            return { content: `已选择 ${describeElement(parent)} 的选项 "${target.value}"` };
          }
        }

        if (target instanceof HTMLElement) {
          scrollIntoViewIfNeeded(target);
          // stable 检查（参考 Playwright）
          if (!force) await checkElementStable(target, 500);
          // hit-target 检查
          if (!force) {
            const blocker = checkHitTarget(target);
            if (blocker) {
              scrollIntoViewIfNeeded(target, 1);
              await sleep(100);
              // 第二次检查仍被遮挡时 warn 但不阻断
            }
          }
          dispatchClickEvents(target, clickCount);
        } else {
          target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        }
        return { content: `已点击 ${describeElement(target)}` };
      }

      // ─── fill（参考 Playwright 分类型策略） ───
      case "fill": {
        const value = params.value as string;
        if (value === undefined) return { content: "缺少 value 参数" };
        const target = retarget(el, "follow-label");

        // role=slider 特化：优先写关联数字输入框，其次点击离散子项（评分星级）
        if (target instanceof HTMLElement && target.getAttribute("role") === "slider") {
          const numericValue = Number(value);
          if (!Number.isFinite(numericValue)) {
            const guessed = guessNearbyFillTarget(target, value);
            if (guessed) {
              const guessedResult = await executeFillOnResolvedTarget(guessed, value, selector, action, "heuristic-nearby-target");
              if (guessedResult) return guessedResult;
            }
            return { content: `"${selector}" 为 role=slider，未找到可推断填写目标`, details: { error: true, code: "UNSUPPORTED_FILL_TARGET", action, selector } };
          }

          const linkedInput = findAssociatedSliderInput(target);
          if (linkedInput) {
            const filled = await executeFillOnResolvedTarget(linkedInput, String(numericValue), selector, action, `from ${describeElement(target)}`);
            if (filled) return filled;
          }

          const min = Number(target.getAttribute("aria-valuemin") ?? "1");
          const max = Number(target.getAttribute("aria-valuemax") ?? String(target.children.length || 5));
          const discreteCount = Number.isFinite(max - min + 1) ? Math.max(1, Math.round(max - min + 1)) : target.children.length;
          const desiredIndex = Math.round(numericValue - min);
          const children = Array.from(target.children).filter((node): node is HTMLElement => node instanceof HTMLElement);

          if (children.length >= discreteCount && desiredIndex >= 0 && desiredIndex < children.length) {
            const item = children[desiredIndex];
            scrollIntoViewIfNeeded(item);
            dispatchClickEvents(item);
            return { content: `已点击 ${describeElement(item)}，设置 ${describeElement(target)} 值为 ${numericValue}` };
          }

          const guessed = guessNearbyFillTarget(target, String(numericValue));
          if (guessed) {
            const guessedResult = await executeFillOnResolvedTarget(guessed, String(numericValue), selector, action, "heuristic-nearby-target");
            if (guessedResult) return guessedResult;
          }

          return { content: `"${selector}" 为 role=slider，但未找到可写入输入框或可点击离散子项`, details: { error: true, code: "UNSUPPORTED_FILL_TARGET", action, selector } };
        }

        const directFilled = await executeFillOnResolvedTarget(target, value, selector, action);
        if (directFilled) return directFilled;

        const guessed = guessNearbyFillTarget(target, value);
        if (guessed) {
          const guessedResult = await executeFillOnResolvedTarget(guessed, value, selector, action, "heuristic-nearby-target");
          if (guessedResult) return guessedResult;
        }

        return { content: `"${selector}" 不是可编辑元素，且未在附近找到可推断填写目标`, details: { error: true, code: "UNSUPPORTED_FILL_TARGET", action, selector } };
      }

      // ─── select_option（参考 Playwright selectOptions 多策略匹配） ───
      case "select_option": {
        const value = params.value as string | undefined;
        const label = params.label as string | undefined;
        const index = typeof params.index === "number" ? Math.floor(params.index) : undefined;
        if (value === undefined && label === undefined && index === undefined) {
          return { content: "缺少可选参数：value 或 label 或 index" };
        }

        const target = retarget(el, "follow-label");

        // 非原生 <select>：自定义下拉
        if (!(target instanceof HTMLSelectElement)) {
          if (!(target instanceof HTMLElement)) return { content: `"${selector}" 不是下拉框元素` };
          scrollIntoViewIfNeeded(target);
          const wanted = (label ?? value ?? "").trim();
          if (!wanted) return { content: `"${selector}" 为自定义下拉时，需提供 value 或 label` };
          dispatchClickEvents(target); // 点击触发器打开
          await waitForDropdownPopup(800);
          const option = findVisibleOptionByText(wanted);
          if (!option) return { content: `未找到与 "${wanted}" 匹配的可见下拉选项（自定义下拉）`, details: { error: true, code: "OPTION_NOT_FOUND", action, selector, wanted } };
          dispatchClickEvents(option);
          return { content: `已在自定义下拉中选择 "${wanted}"` };
        }

        // 原生 <select>：模拟真实用户交互，先 click 再选择
        scrollIntoViewIfNeeded(target);
        dispatchClickEvents(target);
        const options = Array.from(target.options);
        let selected: HTMLOptionElement | undefined;
        if (value !== undefined) selected = options.find(o => o.value === value);
        if (!selected && label !== undefined) { const nl = label.trim().toLowerCase(); selected = options.find(o => o.text.trim().toLowerCase() === nl); }
        if (!selected && value !== undefined) { const nv = value.trim().toLowerCase(); selected = options.find(o => o.text.trim().toLowerCase() === nv); }
        if (!selected && index !== undefined) {
          if (index < 0 || index >= options.length) return { content: `"${selector}" 下拉框不存在 index=${index} 的选项` };
          selected = options[index];
        }
        if (!selected) return { content: `"${selector}" 下拉框中不存在选项 "${value ?? label ?? `index=${index}`}"` };
        // option disabled 检查（参考 Playwright）
        if (selected.disabled) return { content: `"${selector}" 目标选项已禁用：${selected.value}`, details: { error: true, code: "OPTION_DISABLED", action, selector } };
        if (!target.multiple) { for (const o of options) o.selected = false; }
        selected.selected = true;
        target.value = selected.value;
        dispatchInputEvents(target);
        return { content: `已选择 ${describeElement(target)}: value="${selected.value}", label="${selected.text.trim()}"` };
      }

      // ─── clear ───
      case "clear": {
        const target = retarget(el, "follow-label");
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          scrollIntoViewIfNeeded(target);
          target.focus(); selectText(target);
          setNativeValue(target as HTMLInputElement, "");
          dispatchInputEvents(target);
          return { content: `已清空 ${describeElement(target)}` };
        }
        if (target instanceof HTMLSelectElement) {
          target.focus(); target.value = "";
          dispatchInputEvents(target);
          return { content: `已清空 ${describeElement(target)}` };
        }
        if (target instanceof HTMLElement && target.isContentEditable) {
          target.focus(); selectText(target);
          document.execCommand("delete", false, undefined);
          return { content: `已清空 ${describeElement(target)}` };
        }
        return { content: `"${selector}" 不是可清空元素` };
      }

      // ─── check / uncheck（参考 Playwright：通过 click 切换 + 验证状态） ───
      case "check":
      case "uncheck": {
        const wantChecked = action === "check";
        const current = getChecked(el);
        if (current === "error") {
          return { content: `"${selector}" 不是 checkbox/radio/[role=checkbox]/[role=radio]，无法 ${action}`, details: { error: true, code: "NOT_CHECKABLE", action, selector } };
        }
        // 已是目标状态（幂等，参考 Playwright）
        if (current === wantChecked) return { content: `${describeElement(el)} 已经是${wantChecked ? "选中" : "未选中"}状态` };
        // radio 不能 uncheck
        if (!wantChecked && el instanceof HTMLInputElement && el.type === "radio") {
          return { content: `无法取消 radio 按钮的选中状态`, details: { error: true, code: "CANNOT_UNCHECK_RADIO", action, selector } };
        }
        // 通过 click 切换（参考 Playwright _setChecked）
        const pointerTarget = resolvePointerActionTarget(el);
        scrollIntoViewIfNeeded(pointerTarget);
        if (pointerTarget instanceof HTMLElement) dispatchClickEvents(pointerTarget);
        else pointerTarget.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        // 验证状态变更
        await sleep(50);
        const finalState = getChecked(el);
        if (finalState !== wantChecked && el instanceof HTMLInputElement) {
          el.checked = wantChecked;
          dispatchInputEvents(el);
        }
        return { content: `已${wantChecked ? "勾选" : "取消勾选"} ${describeElement(el)}` };
      }

      // ─── type（逐字符键入） ───
      case "type": {
        const value = params.value as string;
        if (value === undefined) return { content: "缺少 value 参数" };
        const target = retarget(el, "follow-label");
        scrollIntoViewIfNeeded(target);
        // 模拟真实用户交互：先 click 再逐字输入（dispatchClickEvents 内含 focus）
        if (target instanceof HTMLElement) dispatchClickEvents(target);
        else if (target instanceof SVGElement) target.focus();

        for (const char of value) {
          const init: KeyboardEventInit = { key: char, code: resolveKeyCode(char), bubbles: true, cancelable: true };
          target.dispatchEvent(new KeyboardEvent("keydown", init));
          target.dispatchEvent(new KeyboardEvent("keypress", init));
          if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
            const proto = target instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
            const nativeSet = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            if (nativeSet) nativeSet.call(target, target.value + char); else target.value += char;
          } else if (target instanceof HTMLElement && target.isContentEditable) {
            document.execCommand("insertText", false, char);
          }
          target.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
          target.dispatchEvent(new KeyboardEvent("keyup", init));
        }
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          target.dispatchEvent(new Event("change", { bubbles: true }));
        }
        return { content: `已逐字输入到 ${describeElement(target)}: "${value}"` };
      }

      // ─── focus（参考 Playwright：双次 focus） ───
      case "focus": {
        const target = retarget(el, "follow-label");
        if (target instanceof HTMLElement || target instanceof SVGElement) {
          target.focus(); target.focus(); // Playwright workaround: 双次 focus
        }
        return { content: `已聚焦 ${describeElement(target)}` };
      }

      // ─── hover ───
      case "hover": {
        const target = retarget(el, "none");
        scrollIntoViewIfNeeded(target);
        if (!force) await checkElementStable(target, 500);
        if (target instanceof HTMLElement) {
          dispatchHoverEvents(target);
          forceHoverStyles(target);
        }
        return { content: `已悬停 ${describeElement(target)}` };
      }

      // ─── scroll（组件内滚动，适配时间滚轮/虚拟列表） ───
      case "scroll": {
        const target = retarget(el, "none");
        const deltaY = typeof params.deltaY === "number"
          ? params.deltaY
          : (typeof params.value === "string" && !Number.isNaN(Number(params.value)) ? Number(params.value) : 180);
        const deltaX = typeof params.deltaX === "number" ? params.deltaX : 0;
        const rawSteps = typeof params.steps === "number" ? Math.floor(params.steps) : 1;
        const steps = Math.min(20, Math.max(1, rawSteps));

        if (target instanceof HTMLElement) {
          scrollIntoViewIfNeeded(target);
          for (let i = 0; i < steps; i++) {
            target.scrollBy({ top: deltaY, left: deltaX, behavior: "auto" });
            target.dispatchEvent(new WheelEvent("wheel", {
              bubbles: true,
              cancelable: true,
              deltaY,
              deltaX,
            }));
          }
          return { content: `已滚动 ${describeElement(target)}: deltaY=${deltaY}, deltaX=${deltaX}, steps=${steps}` };
        }

        for (let i = 0; i < steps; i++) {
          target.dispatchEvent(new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            deltaY,
            deltaX,
          }));
        }
        return { content: `已滚动 ${describeElement(target)}: deltaY=${deltaY}, deltaX=${deltaX}, steps=${steps}` };
      }

      // ─── press（支持组合键） ───
      case "press": {
        const key = (params.key as string) || (params.value as string);
        if (!key) return { content: "缺少 key 参数（如 Enter, Escape, Tab, Control+a）" };
        const target = retarget(el, "none");
        scrollIntoViewIfNeeded(target);
        if (target instanceof HTMLElement) target.focus();
        executePress(target, key);
        // Enter 特殊：触发 form submit
        const mainKey = splitKeyCombo(key).pop();
        if (mainKey === "Enter") {
          const form = (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) ? (target.form ?? target.closest("form")) : target.closest("form");
          form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        }
        return { content: `已在 ${describeElement(target)} 上按下 ${key}` };
      }

      // ─── 读取类 ───
      case "get_text": {
        const text = el.textContent?.trim() ?? "";
        return { content: `${describeElement(el)} 的文本内容：${text || "(空)"}` };
      }
      case "get_attr": {
        const attribute = params.attribute as string;
        if (!attribute) return { content: "缺少 attribute 参数" };
        const attrName = attribute.toLowerCase();
        if (attrName === "checked") {
          if (el instanceof HTMLInputElement) return { content: `${describeElement(el)} 的 checked = ${String(el.checked)}` };
          return { content: `${describeElement(el)} 的 checked = ${el.getAttribute("aria-checked") ?? "(不存在)"}` };
        }
        if (attrName === "selected") {
          if (el instanceof HTMLOptionElement) return { content: `${describeElement(el)} 的 selected = ${String(el.selected)}` };
          return { content: `${describeElement(el)} 的 selected = ${el.getAttribute("aria-selected") ?? "(不存在)"}` };
        }
        if (attrName === "disabled") {
          if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
            return { content: `${describeElement(el)} 的 disabled = ${String(el.disabled)}` };
          }
        }
        if (attrName === "readonly" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
          return { content: `${describeElement(el)} 的 readonly = ${String(el.readOnly)}` };
        }
        if (attrName === "value" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
          return { content: `${describeElement(el)} 的 value = ${el.value || "(空)"}` };
        }
        return { content: `${describeElement(el)} 的 ${attribute} = ${el.getAttribute(attribute) ?? "(不存在)"}` };
      }

      // ─── 修改类 ───
      case "set_attr": {
        const attribute = params.attribute as string;
        const value = params.value as string;
        if (!attribute || value === undefined) return { content: "缺少 attribute 或 value 参数" };
        el.setAttribute(attribute, value);
        return { content: `已设置 ${describeElement(el)} 的 ${attribute}="${value}"` };
      }
      case "add_class": {
        const className = params.className as string;
        if (!className) return { content: "缺少 className 参数" };
        el.classList.add(className);
        return { content: `已添加 class "${className}" 到 ${describeElement(el)}` };
      }
      case "remove_class": {
        const className = params.className as string;
        if (!className) return { content: "缺少 className 参数" };
        el.classList.remove(className);
        return { content: `已移除 ${describeElement(el)} 的 class "${className}"` };
      }

      default:
        return { content: `未知的 DOM 动作: ${action}` };
    }
  } catch (err) {
    return { content: `DOM 操作 "${action}" 失败: ${err instanceof Error ? err.message : String(err)}`, details: { error: true, action, selector } };
  }
}
