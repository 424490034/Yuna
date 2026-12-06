/**
 * 提交信息归一化与校验：统一 Unicode、规范主题/正文/尾注格式并给出可读错误。
 *
 * 主题遵循 `type(scope): description`，类型限定在常用集合内；正文折叠空行并限制行宽；
 * Fixes 尾注按规范化值去重，正文中已存在的尾注不会重复追加。
 */

/** 允许的提交类型 */
export const ALLOWED_COMMIT_TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'test', 'chore'] as const;

/** 提交类型 */
export type CommitType = (typeof ALLOWED_COMMIT_TYPES)[number];

/** 主题最大长度（字符数） */
const SUBJECT_MAX_LENGTH = 72;

/** 正文单行最大长度（字符数） */
const BODY_LINE_MAX_LENGTH = 100;

/** 主题结构：type(scope)!: description */
const SUBJECT_PATTERN =
	/^(?<type>[A-Za-z][A-Za-z0-9]*)(?:\((?<scope>[^()\r\n]*)\))?(?<breaking>!)?:[ \t]+(?<description>.+)$/;

/** 作用域格式：小写字母或数字开头，仅允许小写字母、数字、点、下划线、斜杠与连字符 */
const SCOPE_PATTERN = /^[a-z0-9][a-z0-9._/-]*$/;

/** 作用域最大层级（两段） */
const SCOPE_MAX_SEGMENTS = 2;

/** 正文中已存在的 Fixes 行 */
const BODY_FIXES_PATTERN = /^Fixes[ \t]+(.+)$/i;

/** 提交请求 */
export interface CommitRequest {
	subject: string;
	body?: string | readonly string[];
	fixes?: number | string | ReadonlyArray<number | string>;
	/** 替换 HEAD；仅允许本会话选择性提交产生的 HEAD */
	amend?: boolean;
	/** 跳过 pre-commit 与 commit-msg 钩子 */
	noVerify?: boolean;
}

/** 归一化字符串为 NFC 并统一换行 */
function normalizeText(value: string): string {
	return value.normalize('NFC').replace(/\r\n?/g, '\n');
}

/** 折叠正文：清理行尾空白、去掉首尾空行并压缩连续空行 */
function normalizeBody(raw: string): string {
	const lines = normalizeText(raw)
		.split('\n')
		.map((line) => line.replace(/[ \t]+$/g, ''));
	const collapsed: string[] = [];
	for (const line of lines) {
		if (line === '' && (collapsed.length === 0 || collapsed[collapsed.length - 1] === '')) {
			continue;
		}
		collapsed.push(line);
	}
	while (collapsed.length > 0 && collapsed[collapsed.length - 1] === '') {
		collapsed.pop();
	}
	return collapsed.join('\n');
}

/** 校验正文行宽，超限时给出可读错误 */
function assertBodyWidth(body: string): void {
	const lines = body.split('\n');
	for (let index = 0; index < lines.length; index++) {
		const length = [...lines[index]].length;
		if (length > BODY_LINE_MAX_LENGTH) {
			throw new Error(
				`Commit body line ${index + 1} is too long (${length} > ${BODY_LINE_MAX_LENGTH} characters); wrap it.`,
			);
		}
	}
}

/** 校验并归一化提交主题 */
function normalizeSubject(raw: string): string {
	const text = raw.normalize('NFC');
	if (/[\r\n]/.test(text)) {
		throw new Error('Commit subject must be a single line; move extra details into `body`.');
	}
	const subject = text.trim();
	if (!subject) {
		throw new Error('Commit subject is empty.');
	}
	const length = [...subject].length;
	if (length > SUBJECT_MAX_LENGTH) {
		throw new Error(`Commit subject is too long (${length} > ${SUBJECT_MAX_LENGTH} characters).`);
	}
	const match = SUBJECT_PATTERN.exec(subject);
	const groups = match?.groups;
	if (!groups) {
		throw new Error(
			'Commit subject must follow `type(scope): description`, e.g. `feat(core): add hunk validation`.',
		);
	}
	const type = groups.type.toLowerCase();
	if (!(ALLOWED_COMMIT_TYPES as readonly string[]).includes(type)) {
		throw new Error(
			`Unsupported commit type "${groups.type}". Allowed types: ${ALLOWED_COMMIT_TYPES.join(', ')}.`,
		);
	}
	const scope = groups.scope;
	if (scope !== undefined) {
		const segments = scope.split('/');
		if (
			!SCOPE_PATTERN.test(scope) ||
			segments.length > SCOPE_MAX_SEGMENTS ||
			segments.some((segment) => segment.length === 0)
		) {
			throw new Error(
				`Commit scope "${scope}" is invalid; use lowercase letters, digits and . _ - / with at most two segments.`,
			);
		}
	}
	const description = groups.description.trim();
	if (!description) {
		throw new Error('Commit description is empty.');
	}
	const breaking = groups.breaking ?? '';
	return `${type}${scope !== undefined ? `(${scope})` : ''}${breaking}: ${description}`;
}

/** 归一化单个 Fixes 引用；空值返回 undefined */
function normalizeFixReference(reference: number | string): string | undefined {
	const text = String(reference).normalize('NFC').trim();
	if (!text) {
		return undefined;
	}
	return /^\d+$/.test(text) ? `#${text}` : text;
}

/** 收集正文中已存在的 Fixes 引用，避免尾注重复追加 */
function collectBodyFixes(body: string): Set<string> {
	const references = new Set<string>();
	for (const line of body.split('\n')) {
		const match = BODY_FIXES_PATTERN.exec(line.trim());
		const reference = match ? normalizeFixReference(match[1]) : undefined;
		if (reference !== undefined) {
			references.add(reference);
		}
	}
	return references;
}

/** 生成去重后的 Fixes 尾注行 */
function buildFixLines(fixes: CommitRequest['fixes'], bodyFixes: ReadonlySet<string>): string[] {
	const references = fixes === undefined ? [] : typeof fixes === 'object' ? [...fixes] : [fixes];
	const seen = new Set<string>();
	const lines: string[] = [];
	for (const reference of references) {
		const normalized = normalizeFixReference(reference);
		if (normalized === undefined || seen.has(normalized) || bodyFixes.has(normalized)) {
			continue;
		}
		seen.add(normalized);
		lines.push(`Fixes ${normalized}`);
	}
	return lines;
}

/** 组装提交信息：单行主题 + 空行 + 正文 + Fixes 尾注 */
export function composeMessage(request: CommitRequest): string {
	const subject = normalizeSubject(request.subject);
	const rawBody = typeof request.body === 'string' ? request.body : (request.body ?? []).join('\n');
	const body = normalizeBody(rawBody);
	assertBodyWidth(body);
	const fixes = buildFixLines(request.fixes, collectBodyFixes(body));
	return `${[subject, body, fixes.join('\n')].filter(Boolean).join('\n\n')}\n`;
}
