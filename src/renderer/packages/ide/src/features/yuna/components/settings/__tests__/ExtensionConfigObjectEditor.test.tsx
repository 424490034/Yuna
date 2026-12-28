/**
 * @jest-environment jsdom
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { ExtensionConfigObjectEditor } from '../../../../../../../agent-chat/src/components/settings/ExtensionConfigObjectEditor';
import { readConfigurationDefault } from '../../../../../../../agent-chat/src/extensions/extConfigurationFields';

/** 用数字输入框作为标量控件渲染替身，便于断言值类型 */
function renderNumberControl(_field: unknown, value: unknown, onChange: (next: number) => void) {
	return (
		<input
			type="number"
			value={typeof value === 'number' ? value : 0}
			onChange={(event) => onChange(Number(event.target.value))}
		/>
	);
}

/** 渲染结构化编辑器 */
function renderEditor(schema: unknown, value: Parameters<typeof readConfigurationDefault>[0] extends never ? never : ReturnType<typeof readConfigurationDefault>) {
	return render(
		<ExtensionConfigObjectEditor
			schema={schema}
			value={value ?? null}
			onChange={() => undefined}
			readonlyJsonText="{}"
			fallbackHint="fallback"
			renderScalarControl={renderNumberControl as never}
		/>
	);
}

describe('ExtensionConfigObjectEditor', () => {
	it('对象默认值完整回填，编辑一个子字段时保留其余字段', () => {
		const schema = {
			type: 'object',
			default: { a: 1, b: 2 },
			properties: { a: { type: 'number' }, b: { type: 'number' } },
		};
		const onChange = jest.fn();
		render(
			<ExtensionConfigObjectEditor
				schema={schema}
				value={readConfigurationDefault(schema) ?? null}
				onChange={onChange}
				readonlyJsonText="{}"
				fallbackHint="fallback"
				renderScalarControl={renderNumberControl as never}
			/>
		);
		const inputs = screen.getAllByRole('spinbutton');
		expect(inputs.map((input) => (input as HTMLInputElement).value)).toEqual(['1', '2']);
		fireEvent.change(inputs[0]!, { target: { value: '3' } });
		expect(onChange).toHaveBeenCalledWith({ a: 3, b: 2 });
	});

	it('可空对象与可空数组 schema 仍渲染结构化控件，不退化为只读 JSON', () => {
		const objectSchema = {
			type: ['object', 'null'],
			properties: { a: { type: 'number' } },
		};
		const { container, rerender } = renderEditor(objectSchema, { a: 1 });
		expect(container.querySelector('.ref-extcfg-readonly-json')).toBeNull();
		expect(screen.getByRole('spinbutton')).toHaveValue(1);

		const arraySchema = { type: ['array', 'null'], items: { type: 'number' } };
		rerender(
			<ExtensionConfigObjectEditor
				schema={arraySchema}
				value={[2]}
				onChange={() => undefined}
				readonlyJsonText="[]"
				fallbackHint="fallback"
				renderScalarControl={renderNumberControl as never}
			/>
		);
		expect(container.querySelector('.ref-extcfg-readonly-json')).toBeNull();
		expect(screen.getByRole('spinbutton')).toHaveValue(2);
	});
});
