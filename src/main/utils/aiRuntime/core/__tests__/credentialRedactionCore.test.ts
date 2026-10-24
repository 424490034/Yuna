/**
 * @jest-environment node
 */
// info credentialRedactionCore 单元测试 — 出站凭证脱敏（纯函数）
// info 覆盖：四类 token 形态识别；熵值校验防误伤；开关门控

import {
	redactSensitiveCredentials,
	redactTextPartsInPrompt,
} from '../credentialRedactionCore';
import type { LanguageModelV3Prompt } from '@ai-sdk/provider';

describe('redactSensitiveCredentials（凭证脱敏）', () => {
	it('OpenAI/Anthropic/GitHub/GitLab token 形态 → 分类占位符', () => {
		expect(redactSensitiveCredentials('key sk-proj-abcdefghijklmnopqrstuvwxyz1234567890abcd end', true)).toContain('[openai_token_redacted]');
		expect(redactSensitiveCredentials('key sk-ant-abcdefghijklmnopqrstuvwxyz1234567890 end', true)).toContain('[anthropic_token_redacted]');
		expect(redactSensitiveCredentials('tok ghp_abcdefghijklmnopqrstuvwxyz0123456789abcd end', true)).toContain('[github_token_redacted]');
		expect(redactSensitiveCredentials('tok glpat-Abcdefghij0123456789 end', true)).toContain('[gitlab_token_redacted]');
	});

	it('低熵内容（纯重复/纯数字）不误伤', () => {
		const text = 'sk-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
		expect(redactSensitiveCredentials(text, true)).toBe(text);
	});

	it('开关关闭 → 原样返回', () => {
		const text = 'key sk-proj-abcdefghijklmnopqrstuvwxyz1234567890abcd end';
		expect(redactSensitiveCredentials(text, false)).toBe(text);
	});
});

describe('redactTextPartsInPrompt（prompt 级文本脱敏，copy-on-write）', () => {
	it('文本 part 命中 token → 替换并返回新数组；无命中 → 原引用', () => {
		const prompt = [
			{ role: 'user', content: [{ type: 'text', text: '读取到 key sk-proj-abcdefghijklmnopqrstuvwxyz1234567890abcd 请分析' }] },
		] as unknown as LanguageModelV3Prompt;
		const out = redactTextPartsInPrompt(prompt, true);
		expect(out).not.toBe(prompt);
		const content = (out[0] as { content: Array<{ text: string }> }).content;
		expect(content[0].text).toContain('[openai_token_redacted]');
		// info 无命中的 prompt 原引用返回
		const clean = [
			{ role: 'user', content: [{ type: 'text', text: '普通问题' }] },
		] as unknown as LanguageModelV3Prompt;
		expect(redactTextPartsInPrompt(clean, true)).toBe(clean);
	});
});
