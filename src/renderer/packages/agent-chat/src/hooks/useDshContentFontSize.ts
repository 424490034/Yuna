/**
 * 会话内容字号：读写 DSH 主题插件 `ui-theme` 配置里的正文字号。
 *
 * DSH 会话正文的字号由主题插件的配置驱动；Yuna 外观 Tab 直接复用这份配置，
 * 不再展示官方平铺的通用设置项，避免出现两套入口与两套状态。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	getDshConfigFormsService,
	type DshConfigForm,
	type DshConfigFormSnapshot,
} from '../extensions/dshRuntime/dshConfigFormsBridge';

/** 会话内容字号下限（与 DSH 主题插件一致） */
export const DSH_CONTENT_FONT_SIZE_MIN = 10;
/** 会话内容字号上限（与 DSH 主题插件一致） */
export const DSH_CONTENT_FONT_SIZE_MAX = 22;
/** 会话内容字号默认值 */
export const DSH_CONTENT_FONT_SIZE_DEFAULT = 14;

/** 读取主题插件配置的 shell 最小接口 */
export type DshContentFontSizeShell = {
	invoke: (channel: string, payload?: unknown) => Promise<unknown>;
} | null;

/** 会话内容字号读写结果 */
export interface UseDshContentFontSizeResult {
	/** 输入框草稿值 */
	draft: string;
	/** 已保存的合法字号（读取中或不可用时为默认值） */
	value: number;
	/** 配置已就绪且可写 */
	ready: boolean;
	/** 正在保存 */
	saving: boolean;
	/** 最近一次保存失败 */
	failed: boolean;
	/** 修改输入框草稿 */
	onChangeDraft: (raw: string) => void;
	/** 提交草稿（失焦 / 回车触发） */
	commit: () => void;
	/** 放弃草稿（Esc 触发） */
	revert: () => void;
}

/** 从配置快照中取合法的会话内容字号 */
function readFontSize(snapshot: DshConfigFormSnapshot | null): number | null {
	const raw = snapshot?.value?.fontSize;
	if (
		typeof raw !== 'number' ||
		!Number.isInteger(raw) ||
		raw < DSH_CONTENT_FONT_SIZE_MIN ||
		raw > DSH_CONTENT_FONT_SIZE_MAX
	) {
		return null;
	}
	return raw;
}

/**
 * 会话内容字号 hook
 *
 * @param shell 平台 shell（缺省时配置不可写，控件保持禁用）
 */
export function useDshContentFontSize(shell: DshContentFontSizeShell): UseDshContentFontSizeResult {
	/** 共享的主题插件配置表单（同一 shell 引用稳定） */
	const form: DshConfigForm | null = useMemo(
		() =>
			shell
				? getDshConfigFormsService(
						shell as unknown as NonNullable<Window['yunaShell']>,
					).get('ui-theme')
				: null,
		[shell],
	);
	/** 配置快照 */
	const [snapshot, setSnapshot] = useState<DshConfigFormSnapshot | null>(() => form?.getSnapshot() ?? null);
	/** 输入框草稿 */
	const [draft, setDraft] = useState<string>(String(DSH_CONTENT_FONT_SIZE_DEFAULT));
	/** 是否正在保存 */
	const [saving, setSaving] = useState(false);
	/** 是否保存失败 */
	const [failed, setFailed] = useState(false);
	/** 保存中同步锁（防连点重复提交） */
	const savingRef = useRef(false);
	/** 上一次回填到草稿的已保存值 */
	const syncedValueRef = useRef<number | null>(null);

	/** 订阅配置快照 */
	useEffect(() => {
		if (!form) {
			setSnapshot(null);
			return;
		}
		setSnapshot(form.getSnapshot());
		return form.subscribe(() => setSnapshot(form.getSnapshot()));
	}, [form]);

	/** 已保存的合法字号（缺失时回落默认值） */
	const value = readFontSize(snapshot) ?? DSH_CONTENT_FONT_SIZE_DEFAULT;
	/** 配置已就绪且可写 */
	const ready = snapshot?.status === 'ready' && snapshot.writable;

	/** 外部已保存值变化时回填输入框，不覆盖用户未提交的草稿中间态 */
	useEffect(() => {
		if (snapshot?.status !== 'ready') {
			return;
		}
		const next = readFontSize(snapshot);
		if (next === null || syncedValueRef.current === next) {
			return;
		}
		syncedValueRef.current = next;
		setDraft(String(next));
		setFailed(false);
	}, [snapshot]);

	/** 修改草稿（同时清掉上次失败提示） */
	const onChangeDraft = useCallback((raw: string): void => {
		setDraft(raw);
		setFailed(false);
	}, []);

	/** 提交草稿 */
	const commit = useCallback((): void => {
		if (!form || !ready || savingRef.current) {
			return;
		}
		const parsed = Number(draft);
		if (
			!Number.isInteger(parsed) ||
			parsed < DSH_CONTENT_FONT_SIZE_MIN ||
			parsed > DSH_CONTENT_FONT_SIZE_MAX
		) {
			setDraft(String(value));
			setFailed(false);
			return;
		}
		if (parsed === value) {
			setDraft(String(parsed));
			return;
		}
		savingRef.current = true;
		setSaving(true);
		setFailed(false);
		void form
			.set('fontSize', parsed)
			.then((ok) => {
				if (!ok) {
					setFailed(true);
					return;
				}
				setDraft(String(parsed));
			})
			.catch(() => {
				setFailed(true);
			})
			.finally(() => {
				savingRef.current = false;
				setSaving(false);
			});
	}, [draft, form, ready, value]);

	/** 放弃草稿并回到已保存值 */
	const revert = useCallback((): void => {
		setDraft(String(value));
		setFailed(false);
	}, [value]);

	return { draft, value, ready, saving, failed, onChangeDraft, commit, revert };
}
