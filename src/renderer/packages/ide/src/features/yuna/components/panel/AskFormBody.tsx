/**
 * ask 表单主体：按分组渲染上下文区块与字段。
 */
import { useMemo } from 'react';
import type {
	FormBlock,
	FormField,
	HtmlForm,
} from '../../../../../../../../shared/ide/askForm/types';
import type { AskFormState } from '../../hooks/useAskFormState';
import { AskFormField } from './AskFormField';
import { AskFormSpans } from './AskFormSpans';

type AskFormBodyProps = {
	/** 表单模型 */
	form: HtmlForm;
	/** 表单状态 */
	state: AskFormState;
	/** 是否禁用 */
	disabled: boolean;
};

/** 渲染单个区块 */
function renderBlock(
	block: FormBlock,
	key: string,
	fieldIndex: Map<FormField, number>,
	state: AskFormState,
	disabled: boolean,
) {
	switch (block.kind) {
		case 'text':
			return block.heading ? (
				<h4 key={key} className="ref-ask-heading">
					<AskFormSpans spans={block.spans} />
				</h4>
			) : (
				<p key={key} className="ref-ask-text">
					<AskFormSpans spans={block.spans} />
				</p>
			);
		case 'list':
			return block.ordered ? (
				<ol key={key} className="ref-ask-list">
					{block.items.map((item, index) => (
						<li key={`${key}-${index}`}>
							<AskFormSpans spans={item} />
						</li>
					))}
				</ol>
			) : (
				<ul key={key} className="ref-ask-list">
					{block.items.map((item, index) => (
						<li key={`${key}-${index}`}>
							<AskFormSpans spans={item} />
						</li>
					))}
				</ul>
			);
		case 'pre':
			return (
				<pre key={key} className="ref-ask-pre">
					{block.text}
				</pre>
			);
		case 'table':
			return (
				<table key={key} className="ref-ask-table">
					{block.headerRows > 0 ? (
						<thead>
							{block.rows.slice(0, block.headerRows).map((row, rowIndex) => (
								<tr key={`${key}-head-${rowIndex}`}>
									{row.map((cell, cellIndex) => (
										<th key={`${key}-head-${rowIndex}-${cellIndex}`}>
											<AskFormSpans spans={cell} />
										</th>
									))}
								</tr>
							))}
						</thead>
					) : null}
					<tbody>
						{block.rows.slice(block.headerRows).map((row, rowIndex) => (
							<tr key={`${key}-row-${rowIndex}`}>
								{row.map((cell, cellIndex) => (
									<td key={`${key}-row-${rowIndex}-${cellIndex}`}>
										<AskFormSpans spans={cell} />
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			);
		case 'image':
			return block.error ? (
				<div key={key} className="ref-ask-media-error">
					{block.alt || 'image'} · {block.error}
				</div>
			) : (
				<img key={key} className="ref-ask-image" src={block.src} alt={block.alt} />
			);
		case 'svg':
			return block.error || !block.dataUrl ? (
				<div key={key} className="ref-ask-media-error">
					{block.alt || 'svg'} · {block.error ?? 'invalid svg'}
				</div>
			) : (
				<img key={key} className="ref-ask-image" src={block.dataUrl} alt={block.alt} />
			);
		case 'field': {
			const index = fieldIndex.get(block.field);
			if (index === undefined) {
				return null;
			}
			const fieldKey = String(index);
			return (
				<AskFormField
					key={key}
					field={block.field}
					draft={state.drafts[fieldKey] ?? {
						checked: [],
						other: '',
						otherActive: false,
						text: '',
						notes: {},
						noteOpen: {},
					}}
					error={state.errors[fieldKey]}
					disabled={disabled}
					onPatch={(patch) => state.patchField(fieldKey, patch)}
					onToggleChoice={(field, optionIndex) =>
						state.toggleChoice(fieldKey, field, optionIndex)
					}
					onToggleOther={(field) => state.toggleOther(fieldKey, field)}
					onNote={(option, text) => state.setNote(fieldKey, option, text)}
					onToggleNote={(option) => state.toggleNoteOpen(fieldKey, option)}
					registerRef={(node) => {
						state.fieldRefs.current[fieldKey] = node;
					}}
				/>
			);
		}
		default:
			return null;
	}
}

/** 渲染表单主体 */
export function AskFormBody({ form, state, disabled }: AskFormBodyProps) {
	const fieldIndex = useMemo(() => {
		const map = new Map<FormField, number>();
		form.fields.forEach((field, index) => map.set(field, index));
		// info 快照经 JSON 序列化后 block.field 与 fields 数组失去对象身份：
		// info 字段块在文档中的出现顺序与 fields 数组一致，按位置兜底补索引
		let cursor = 0;
		for (const section of form.sections) {
			for (const block of section.blocks) {
				if (block.kind === 'field') {
					if (!map.has(block.field)) {
						map.set(block.field, cursor);
					}
					cursor += 1;
				}
			}
		}
		return map;
	}, [form.sections, form.fields]);

	return (
		<div className="ref-ask-body">
			{form.sections.map((section, sectionIndex) => (
				<section
					key={`section-${sectionIndex}`}
					className={section.fieldset ? 'ref-ask-section is-fieldset' : 'ref-ask-section'}
				>
					{section.title.length > 0 ? (
						<h3 className="ref-ask-section-title">
							<AskFormSpans spans={section.title} />
						</h3>
					) : null}
					{section.blocks.map((block, blockIndex) =>
						renderBlock(
							block,
							`block-${sectionIndex}-${blockIndex}`,
							fieldIndex,
							state,
							disabled,
						),
					)}
				</section>
			))}
		</div>
	);
}
