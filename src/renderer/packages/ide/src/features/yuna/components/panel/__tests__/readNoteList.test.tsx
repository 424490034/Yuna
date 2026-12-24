/** read 警告行列表：位置过滤、无行不占位。 */

import { render } from '@testing-library/react';
import type { ReadNoteLine } from '../../../../../../../agent-chat/src/utils/readResultNotes';
import { ReadNoteList } from '../../../../../../../agent-chat/src/components/panel/ReadNoteList';

/** 构造警告行 */
function makeNotes(): ReadNoteLine[] {
	return [
		{ key: 'head-1', text: '解析路径：/repo/a.ts', placement: 'head' },
		{ key: 'tail-1', text: '结果已截断', placement: 'tail' },
		{ key: 'tail-2', text: '从 :101- 继续读取', placement: 'tail' },
	];
}

describe('ReadNoteList', () => {
	it('只渲染指定位置的行并使用 ref-tool-card-note 类', () => {
		const head = render(<ReadNoteList notes={makeNotes()} placement="head" />);
		expect(head.container.querySelectorAll('.ref-tool-card-note')).toHaveLength(1);
		expect(head.container.textContent).toContain('解析路径：/repo/a.ts');

		const tail = render(<ReadNoteList notes={makeNotes()} placement="tail" />);
		expect(tail.container.querySelectorAll('.ref-tool-card-note')).toHaveLength(2);
		expect(tail.container.textContent).toContain('从 :101- 继续读取');
	});

	it('无行时完全不占位', () => {
		const { container } = render(<ReadNoteList notes={[]} placement="tail" />);
		expect(container.querySelector('.ref-tool-card-notes')).toBeNull();
		expect(container.querySelector('.ref-tool-card-note')).toBeNull();
	});
});
