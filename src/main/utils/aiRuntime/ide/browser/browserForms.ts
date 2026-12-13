// info 表单读取与填充：读取页面表单结构、按字段填值并可选触发提交
// info 读取走页内脚本（自定义元素原生表单控件也能识别）；填充优先按字段选择器写值并派发 input/change

import type { Page } from 'playwright-core';

import { FORM_SUMMARY_SOURCE } from './browserFormsSummarySource';

/** 单个表单控件（同名单选合并为一个字段，选项放进 options） */
export interface FormField {
  /** 控件 CSS 选择器（单选组取首个单选框） */
  selector: string;
  name: string | null;
  /** input 类型、select-one/select-multiple、textarea 或自定义元素标签 */
  type: string;
  /** 可及名称：aria-labelledby、aria-label、label、再退 placeholder/title */
  label: string | null;
  /** 当前值；密码读作 ********，多选列出数组，文件列出文件名 */
  value: string | string[] | null;
  checked?: boolean;
  required: boolean;
  disabled?: true;
  /** 未渲染（display/visibility/hidden） */
  hidden?: true;
  options?: { value: string; label: string }[];
  /** 超出 options 上限（最多 100 条）的选项数 */
  moreOptions?: number;
}

/** 单个表单的结构摘要（或表单外控件集合，selector 为 null） */
export interface FormSummary {
  selector: string | null;
  /** 绝对提交地址；表单外为 null */
  action: string | null;
  /** get / post / dialog；表单外为 null */
  method: string | null;
  fields: FormField[];
  hidden: { name: string; value: string }[];
  submit: { selector: string; text: string }[];
}

/** 填充入参：按字段选择器给定值（布尔用于勾选/取消） */
export interface FormFillEntry {
  /** 字段 CSS 选择器（取自 FormField.selector） */
  selector: string;
  /** 目标值；布尔用于复选框/单选框 */
  value: string | boolean;
}

/** 单字段填充结果 */
export interface FormFillOutcome {
  selector: string;
  ok: boolean;
  error?: string;
}

/** 表单提交结果 */
export interface FormSubmitOutcome {
  ok: boolean;
  error?: string;
  action?: string | null;
  method?: string;
}

/** 页内脚本：按 entries 写值并派发 input/change，返回每个字段的处理结果 */
export const FORM_FILL_SOURCE = `function (entries) {
	const doc = document;
	const results = [];
	const setValue = (el, value) => {
		const proto = el.localName === "textarea" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
		const desc = Object.getOwnPropertyDescriptor(proto, "value");
		if (desc && desc.set) desc.set.call(el, String(value));
		else el.value = String(value);
	};
	for (const entry of entries) {
		let el = null;
		try {
			el = doc.querySelector(entry.selector);
		} catch {
			el = null;
		}
		if (!el) {
			results.push({ selector: entry.selector, ok: false, error: "not-found" });
			continue;
		}
		const tag = el.localName;
		try {
			if (tag === "select") {
				const wanted = String(entry.value);
				let matched = false;
				for (const option of el.options) {
					if (option.value === wanted || option.label === wanted) {
						option.selected = true;
						matched = true;
					} else if (!el.multiple) {
						option.selected = false;
					}
				}
				if (!matched && !el.multiple) {
					results.push({ selector: entry.selector, ok: false, error: "option-not-found" });
					continue;
				}
			} else if (el.type === "checkbox" || el.type === "radio") {
				const on = entry.value === true || entry.value === "true" || entry.value === "1";
				if (!!el.checked !== on) {
					if (typeof el.click === "function") el.click();
					else el.checked = on;
				}
			} else if (tag === "input" || tag === "textarea") {
				setValue(el, entry.value);
			} else if ("value" in el) {
				el.value = String(entry.value);
			} else {
				results.push({ selector: entry.selector, ok: false, error: "not-fillable" });
				continue;
			}
			el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
			el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
			results.push({ selector: entry.selector, ok: true });
		} catch (error) {
			results.push({ selector: entry.selector, ok: false, error: String(error) });
		}
	}
	return results;
}`;

/** 页内脚本：对表单调用 requestSubmit（缺失时退回 submit） */
export const FORM_SUBMIT_SOURCE = `function (selector) {
	const doc = document;
	const node = selector ? doc.querySelector(selector) : null;
	const form = node && node.localName === "form" ? node : node && node.closest ? node.closest("form") : null;
	if (!form) return { ok: false, error: "no-form" };
	if (typeof form.requestSubmit === "function") form.requestSubmit();
	else form.submit();
	return { ok: true, action: form.getAttribute("action"), method: (form.getAttribute("method") || "get").toLowerCase() };
}`;

/** 把读取结果统一成数组（单表单补成一项） */
function normalizeSummaries(value: unknown): FormSummary[] {
  if (Array.isArray(value)) {
    return value as FormSummary[];
  }
  return value && typeof value === 'object' ? [value as FormSummary] : [];
}

/**
 * 读取页面表单结构：无 selector 返回全部表单（含表单外控件集合）；
 * 指定 selector 时返回该表单/元素摘要，选择器不命中返回 null。
 */
export async function summarizeForms(
  page: Page,
  selector?: string,
): Promise<FormSummary | FormSummary[] | null> {
  if (selector === undefined) {
    const value = await page.evaluate(`(${FORM_SUMMARY_SOURCE})(null)`);
    return normalizeSummaries(value);
  }
  const expression = `(() => {
		const node = document.querySelector(${JSON.stringify(selector)});
		return node ? (${FORM_SUMMARY_SOURCE})(node) : null;
	})()`;
  const value = await page.evaluate(expression);
  return (value ?? null) as FormSummary | FormSummary[] | null;
}

/**
 * 按字段填值：逐条写值并派发 input/change；selector 未命中或选项不存在时如实报错。
 * 返回每个字段的处理结果，便于模型定位未生效字段。
 */
export async function fillFormFields(
  page: Page,
  entries: FormFillEntry[],
): Promise<FormFillOutcome[]> {
  if (entries.length === 0) {
    return [];
  }
  const value = await page.evaluate(
    `(${FORM_FILL_SOURCE})(${JSON.stringify(entries)})`,
  );
  return Array.isArray(value) ? (value as FormFillOutcome[]) : [];
}

/** 把值归一为填充脚本可接受的形式（布尔用于勾选，字符串用于其余） */
function coerceFillValue(raw: unknown): string | boolean {
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (typeof raw === 'string' || typeof raw === 'number') {
    return String(raw);
  }
  return '';
}

/**
 * 把模型给的字段映射解析成填充项：fields 为对象时按字段名/标签/选择器匹配，
 * 为数组时直接取 { selector, value }；匹配不到的字段被忽略。
 */
export function resolveFormFillEntries(
  summaries: FormSummary[],
  fields: unknown,
): FormFillEntry[] {
  const entries: FormFillEntry[] = [];
  if (Array.isArray(fields)) {
    for (const item of fields) {
      if (item && typeof item === 'object' && typeof (item as { selector?: unknown }).selector === 'string') {
        entries.push({
          selector: (item as { selector: string }).selector,
          value: coerceFillValue((item as { value?: unknown }).value),
        });
      }
    }
    return entries;
  }
  if (!fields || typeof fields !== 'object') {
    return entries;
  }
  const all = summaries.flatMap((summary) => summary.fields);
  for (const [key, raw] of Object.entries(fields as Record<string, unknown>)) {
    const field =
      all.find((entry) => entry.name === key) ??
      all.find((entry) => entry.label === key) ??
      all.find((entry) => entry.selector === key);
    if (field) {
      entries.push({ selector: field.selector, value: coerceFillValue(raw) });
    }
  }
  return entries;
}

/** 触发表单提交（requestSubmit 优先）；选择器未命中或不在表单内时返回错误 */
export async function submitForm(
  page: Page,
  selector?: string,
): Promise<FormSubmitOutcome> {
  const arg = selector === undefined ? 'null' : JSON.stringify(selector);
  const value = await page.evaluate(`(${FORM_SUBMIT_SOURCE})(${arg})`);
  return (value ?? { ok: false, error: 'no-result' }) as FormSubmitOutcome;
}
