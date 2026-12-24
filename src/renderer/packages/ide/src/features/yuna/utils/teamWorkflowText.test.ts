import { extractTeamLeadNarrative } from '../../../../../agent-chat/src/utils/teamWorkflowText';

describe('extractTeamLeadNarrative', () => {
	it('剥离围栏任务载荷并保留叙事文本', () => {
		const input = `我先安排团队分析。

\`\`\`json
[
  { "expert": "frontend", "task": "Audit UI" }
]
\`\`\``;

		expect(extractTeamLeadNarrative(input)).toBe('我先安排团队分析。');
	});

	it('剥离叙事文本之后的裸 JSON 块', () => {
		const input = `我先分配前端同学查看渲染链路。
[
  { "expert": "frontend", "task": "Audit UI" }
]`;

		expect(extractTeamLeadNarrative(input)).toBe('我先分配前端同学查看渲染链路。');
	});

	it('无围栏载荷时保持纯叙事文本原样', () => {
		const input = '请先明确你要优化的是性能、代码质量还是用户体验。';

		expect(extractTeamLeadNarrative(input)).toBe(input);
	});

	it('从 lead 叙事文本中剥离 html details 折叠块', () => {
		const input = `这里是最终建议。

<details><summary>初始分派说明</summary>
这段折叠细节不应该直接展示给用户。
</details>`;

		expect(extractTeamLeadNarrative(input)).toBe('这里是最终建议。');
	});

	it('提取叙事前先解包结构化助手载荷', () => {
		const input = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{
					type: 'text',
					text: '请先明确你想优化的模块和目标。',
				},
			],
		});

		expect(extractTeamLeadNarrative(input)).toBe('请先明确你想优化的模块和目标。');
	});
});
