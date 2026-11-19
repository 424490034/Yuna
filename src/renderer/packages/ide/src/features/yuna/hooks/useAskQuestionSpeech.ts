/**
 * ask 表单问题朗读：按开关在收到表单时朗读问题文本，关闭/卸载时停止。
 */
import { useEffect, useRef } from 'react';
import { useSpeakVoice, useStopVoice } from '../apis/voice';
import type { AgentUserInputRequest } from '../types/agentSessionTypes';
import { fieldQuestions } from '../../../../../../../shared/ide/askForm/data';

/** 读取 ask 表单的问题文本（命名字段按表单顺序） */
export function buildAskQuestionText(request: AgentUserInputRequest): string {
	if (!Array.isArray(request.form?.fields)) {
		return '';
	}
	const questions = fieldQuestions(request.form);
	return request.form.fields
		.filter((field) => field.name)
		.map((field) => questions.get(field) ?? field.name)
		.filter((text) => text.trim() !== '')
		.join('\n');
}

/** 按开关朗读 ask 问题 */
export function useAskQuestionSpeech(
	request: AgentUserInputRequest,
	enabled: boolean,
): void {
	const [, requestSpeak] = useSpeakVoice();
	const [, requestStop] = useStopVoice();
	const spokenRef = useRef<string | null>(null);
	const stopRef = useRef(requestStop);
	stopRef.current = requestStop;
	const stopTimerRef = useRef<number | null>(null);

	// info 同一请求只朗读一次；恢复态/降级态不朗读
	useEffect(() => {
		if (
			!enabled ||
			request.interrupted ||
			request.interruptedReason ||
			spokenRef.current === request.requestId
		) {
			return;
		}
		const text = buildAskQuestionText(request);
		if (!text) {
			return;
		}
		spokenRef.current = request.requestId;
		void requestSpeak({ data: { text } }).catch(() => undefined);
	}, [enabled, request, requestSpeak]);

	// info 对话框卸载（提交/取消/切线程）时延迟停止朗读；StrictMode 重挂载时取消停止
	useEffect(() => {
		if (stopTimerRef.current !== null) {
			window.clearTimeout(stopTimerRef.current);
			stopTimerRef.current = null;
		}
		return () => {
			stopTimerRef.current = window.setTimeout(() => {
				stopTimerRef.current = null;
				void stopRef.current().catch(() => undefined);
			}, 200);
		};
	}, []);
}
