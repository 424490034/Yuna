/**
 * ask 工具结果卡片：把表单提交文本还原成字段答案与选项备注。
 */
import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { coerceFormData, formAnswers } from '../../../../../../../../shared/ide/askForm/data';
import type { FormAnswer } from '../../../../../../../../shared/ide/askForm/types';
import { parseAskFormHtml } from '../../utils/parseAskFormHtml';

type AskToolResultProps = {
	/** 工具结果文本 */
	result: string;
	/** 是否仍在等待用户填写 */
	pending: boolean;
	/** 原始提问表单 HTML（来自工具调用参数，用于回显题目文本） */
	html?: string;
};

/** 解析后的备注 */
type ParsedNote = {
	question: string;
	option: string;
	name: string;
	value: string;
	text: string;
};

/** 解析后的结果 */
type ParsedResult = {
	timedOut: boolean;
	cancelled: boolean;
	data: Record<string, unknown> | null;
	notes: ParsedNote[];
};

/** 从文本中提取第一个完整 JSON 对象 */
function extractJsonObject(text: string): Record<string, unknown> | null {
	const start = text.indexOf('{');
	if (start === -1) {
		return null;
	}
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let index = start; index < text.length; index += 1) {
		const char = text[index];
		if (inString) {
			if (escaped) {
				escaped = false;
			} else if (char === '\\') {
				escaped = true;
			} else if (char === '"') {
				inString = false;
			}
			continue;
		}
		if (char === '"') {
			inString = true;
			continue;
		}
		if (char === '{') {
			depth += 1;
			continue;
		}
		if (char === '}') {
			depth -= 1;
			if (depth === 0) {
				try {
					const parsed = JSON.parse(text.slice(start, index + 1)) as unknown;
					return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
						? (parsed as Record<string, unknown>)
						: null;
				} catch {
					return null;
				}
			}
		}
	}
	return null;
}

/** 解析工具结果文本 */
export function parseAskToolResult(result: string): ParsedResult {
	const timedOut = result.startsWith('No answer before the timeout');
	const cancelled = result.startsWith('Ask cancelled by the user');
	const data = cancelled ? null : extractJsonObject(result);
	const notes: ParsedNote[] = [];
	for (const line of result.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed.startsWith('- ')) {
			continue;
		}
		const match = /^-\s+(.*?):\s+(.*?)\s+\[(.*?)=(.*?)\]\s+—\s+(.*)$/.exec(trimmed);
		if (match) {
			notes.push({
				question: match[1] ?? '',
				option: match[2] ?? '',
				name: match[3] ?? '',
				value: match[4] ?? '',
				text: match[5] ?? '',
			});
		}
	}
	return { timedOut, cancelled, data, notes };
}

/** 格式化字段值 */
function formatValue(value: unknown): string {
	if (Array.isArray(value)) {
		return value.map((item) => String(item)).join(', ');
	}
	if (typeof value === 'boolean') {
		return value ? 'true' : 'false';
	}
	if (value === null || value === undefined) {
		return '';
	}
	return String(value);
}

/** ask 工具结果卡片 */
export function AskToolResult({ result, pending, html }: AskToolResultProps) {
	const { t } = useI18n();
	const parsed = useMemo(() => parseAskToolResult(result), [result]);
	/** 由原始表单还原的「问题 → 答案」；缺表单或数据时为空数组 */
	const questionAnswers = useMemo<FormAnswer[]>(() => {
		if (!html || !parsed.data) {
			return [];
		}
		const form = parseAskFormHtml(html);
		if (!form) {
			return [];
		}
		return formAnswers(form, coerceFormData(parsed.data)).filter(
			(item) => item.answer.trim() !== '',
		);
	}, [html, parsed]);
	if (pending) {
		return <div className="ref-ask-tool-pending">{t('agent.ask.toolPending')}</div>;
	}
	if (parsed.cancelled) {
		return <div className="ref-ask-tool-pending">{t('agent.ask.toolCancelled')}</div>;
	}
	const entries = parsed.data ? Object.entries(parsed.data) : [];
	return (
		<div className="ref-ask-tool-result">
			<div className="ref-ask-tool-head">
				{parsed.timedOut ? t('agent.ask.toolTimeout') : t('agent.ask.toolResultTitle')}
			</div>
			{questionAnswers.length === 0 && entries.length === 0 && parsed.notes.length === 0 ? (
				<div className="ref-ask-tool-empty">{t('agent.ask.toolEmpty')}</div>
			) : questionAnswers.length > 0 ? (
				<dl className="ref-ask-tool-list">
					{questionAnswers.map((item) => (
						<div key={item.name} className="ref-ask-tool-row">
							<dt>{item.question}</dt>
							<dd>{item.answer}</dd>
						</div>
					))}
				</dl>
			) : entries.length > 0 ? (
				<dl className="ref-ask-tool-list">
					{entries.map(([name, value]) => (
						<div key={name} className="ref-ask-tool-row">
							<dt>{name}</dt>
							<dd>{formatValue(value)}</dd>
						</div>
					))}
				</dl>
			) : null}
			{parsed.notes.length > 0 ? (
				<div className="ref-ask-tool-notes">
					<div className="ref-ask-tool-notes-title">{t('agent.ask.toolNotes')}</div>
					{parsed.notes.map((note, index) => (
						<div key={`${note.name}-${index}`} className="ref-ask-tool-note">
							<span className="ref-ask-tool-note-option">{note.option}</span>
							<span>{note.text}</span>
						</div>
					))}
				</div>
			) : null}
		</div>
	);
}
