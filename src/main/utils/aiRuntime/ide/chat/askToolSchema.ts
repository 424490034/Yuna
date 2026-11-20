/**
 * ask 工具契约：模型用一段 HTML `<form>` 向用户提问，等待提交后返回表单数据。
 */
import { z } from 'zod';
import type { HtmlFormData, OptionNote } from '../../../../../shared/ide/askForm/types';

/** ask 工具描述（模型提示词的一部分） */
export const ASK_TOOL_DESCRIPTION =
	'Ask the user to fill in one HTML form; blocks until they submit or cancel.\n\n' +
	'Ask only for materially different tradeoffs the user must decide.\n' +
	'Default: act using code/config/docs/history and conventions.\n' +
	'Several viable choices: pick conservative/standard, proceed, state choice.\n\n' +
	'<instruction>\n' +
	'- `html`: one <form> of plain semantic HTML, rendered natively in the chat.\n' +
	'  - NEVER <script>, <style>, style=, or buttons (<button>, type="submit"): the UI supplies Submit and Cancel.\n' +
	'- Every control needs a name; the submitted form data arrives as JSON `{"name": value}`.\n' +
	'- One-of: `<input type="radio">`; many-of: type="checkbox"; long lists: <select>.\n' +
	'- Wrap each control in a <label>; group a question in a <fieldset> with a <legend>, or put it in a <p> right before the group.\n' +
	'- Radio, checkbox and select groups automatically get an "Other" free-text answer. NEVER add your own "Other" option or a text field for it.\n' +
	'- Preselect your recommendation with checked/selected/value: those values are submitted if the user does not answer in time.\n' +
	'- Context the user needs to decide (findings, tradeoffs, diffs, drafts) goes inside the form: <p>, <ul>, <table>, <pre>.\n' +
	'- Keep forms short: a few questions, 2–5 options each; ask follow-ups in a later call.\n' +
	'- Answer values:\n' +
	'  - radio group or <select> → the chosen value\n' +
	'  - checkbox group (shared name) or <select multiple> → an array\n' +
	'  - lone checkbox or radio group left unchecked → omitted\n' +
	'  - type="number" → a number; text fields → their text\n' +
	'  - automatic "Other" text → the radio\'s value, or an extra checkbox array entry\n' +
	'- Free input: `<input type="text|number|date|email|url">`, <textarea>; placeholder, min/max, pattern, required are enforced.\n' +
	'- Pictures: `<img src="…" alt="…">` and inline <svg> diagrams, as their own blocks.\n' +
	'  - `src`: an http(s) URL, a data: URI, or a file path relative to the working directory.\n' +
	'  - Inside a <label> an image shows only its alt.\n' +
	'</instruction>';

/** ask 工具输入：单个 HTML 表单 */
export const askInputSchema = z.object({
	html: z.string().min(1).describe('one HTML <form>'),
});

/** ask 工具输入类型 */
export type AskToolInput = z.infer<typeof askInputSchema>;

/** 无可用 UI 时的回退提示 */
export const ASK_HEADLESS_MESSAGE =
	'No user can answer here: this is a background session and nothing reaches the user until your final answer. ' +
	'Do not call ask again. Decide reversible choices yourself; for the rest, finish with your final answer and put each open question there with its options and your recommendation.';

/** 表单没有命名字段时的错误 */
export const ASK_NO_NAMED_CONTROLS_ERROR =
	'Error: the form has no named controls. Put at least one <input>, <select> or <textarea> with a `name` attribute inside the <form>.';

/** ask 提交结果 */
export interface AskSubmission {
	/** 表单数据 */
	data: HtmlFormData;
	/** 选项备注 */
	optionNotes?: OptionNote[];
	/** 是否因超时提交 */
	timedOut?: boolean;
	/** 是否被取消 */
	aborted?: boolean;
}

/** 生成返回给模型的文本 */
export function formatAskResult(submission: AskSubmission): string {
	if (submission.aborted) {
		return 'Ask cancelled by the user.';
	}
	const head = submission.timedOut
		? "No answer before the timeout; submitted the form's current values:"
		: 'User answers:';
	const lines = [head, JSON.stringify(submission.data, null, 2)];
	const notes = submission.optionNotes ?? [];
	if (notes.length > 0) {
		lines.push('Option notes:');
		for (const note of notes) {
			lines.push(
				`- ${note.question}: ${note.option} [${note.name}=${JSON.stringify(note.value)}] — ${note.text}`,
			);
		}
	}
	return lines.join('\n');
}
