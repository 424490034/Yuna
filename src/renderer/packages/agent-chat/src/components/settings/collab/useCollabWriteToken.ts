/**
 * guest 写令牌提交：仅维护输入、提交中与安全错误文案，绝不持久化令牌。
 */
import { useCallback, useRef, useState } from 'react';
import type { CollabRpcBody, CollabRpcResponse } from '../../../types/collabTypes';

/** 写令牌安全文案 */
export interface CollabWriteTokenMessages {
	/** 未填写令牌 */
	required: string;
	/** 提交失败 */
	failed: string;
	/** 服务不可达 */
	unreachable: string;
}

/** 写令牌提交选项 */
export interface CollabWriteTokenOptions {
	/** 服务端签发的连接令牌 */
	connectionToken: string;
	/** 协作 RPC 发送函数 */
	send: (body: CollabRpcBody) => Promise<CollabRpcResponse>;
	/** 安全文案 */
	messages: CollabWriteTokenMessages;
}

/** 写令牌提交结果 */
export interface CollabWriteTokenState {
	/** 当前输入 */
	token: string;
	/** 是否提交中 */
	loading: boolean;
	/** 是否已提交等待宿主校验 */
	submitted: boolean;
	/** 安全错误文案 */
	error: string | null;
	/** 更新输入 */
	setToken: (value: string) => void;
	/** 提交令牌 */
	submit: () => Promise<void>;
	/** 清空输入与状态 */
	reset: () => void;
}

/** guest 写令牌提交 hook */
export function useCollabWriteToken(options: CollabWriteTokenOptions): CollabWriteTokenState {
	const { connectionToken, send, messages } = options;
	const [token, setToken] = useState('');
	const [loading, setLoading] = useState(false);
	const [submitted, setSubmitted] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const submittingRef = useRef(false);

	/** 清空输入与状态（离开房间时调用） */
	const reset = useCallback(() => {
		submittingRef.current = false;
		setToken('');
		setLoading(false);
		setSubmitted(false);
		setError(null);
	}, []);

	/** 提交写令牌：成功后立即清空输入，避免令牌留在界面 */
	const submit = useCallback(async () => {
		if (submittingRef.current) {
			return;
		}
		const value = token.trim();
		if (!value) {
			setError(messages.required);
			return;
		}
		submittingRef.current = true;
		setLoading(true);
		setError(null);
		setSubmitted(false);
		try {
			const response = await send({
				action: 'write-token',
				connectionToken,
				writeToken: value,
			});
			if (!response.ok) {
				setError(messages.failed);
				return;
			}
			setToken('');
			setSubmitted(true);
		} catch {
			setError(messages.unreachable);
		} finally {
			submittingRef.current = false;
			setLoading(false);
		}
	}, [connectionToken, messages, send, token]);

	return { token, loading, submitted, error, setToken, submit, reset };
}
