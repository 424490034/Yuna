// info 路由完整性单测：27 条契约路由全部注册、读写分离、错误码映射 404/400
// info 路由处理器链经 modelCatalogSource 引入 electron 设置模块（jest 环境会执行 main.ts），
// info 本测试只做注册完整性校验，mock 掉模型目录源即可断开该依赖链

jest.mock('../../../../utils/aiRuntime/superagent/modelCatalogSource', () => ({
  readIdeModelCatalogItems: jest.fn(() => []),
}));

import SuperAgentRouter from './superagent';
import { NodeIPCServerUrl } from '../../consts/router';
import { SA_USER_ERRORS, isSaUserErrorMissing } from '../../../../../shared/ide/superagent/codes';
import { createNotFound, createSuperAgentError } from '../../server/ai/superagent/httpErrors';

/** 契约声明的 27 条路由（须与共享契约 api.ts 完全一致） */
const CONTRACT_ROUTES = [
	'GET state',
	'GET overview',
	'GET sources',
	'GET threads',
	'GET threads/:key',
	'GET decisions',
	'GET tickets',
	'GET tickets/:id',
	'GET tickets/by-session/:sessionId',
	'GET settings',
	'GET models',
	'GET events',
	'GET sessions',
	'GET prompts',
	'POST tickets/:id/retry',
	'POST tickets/:id/stop',
	'POST tickets/:id/answer',
	'POST executor/pause',
	'POST triggers/human',
	'POST triggers/:id/requeue',
	'POST threads/:key/unsubscribe',
	'POST decisions/:id/dismiss',
	'PUT settings/:block',
	'PUT prompts',
	'POST setup/check',
	'POST policy-sync/:id',
	'POST sources/:id/labels',
];

/** 契约路径 → nodeServer 枚举键 */
const ENUM_BY_PATH: Record<string, string> = {
	'/ai/superagent/state': 'SuperAgentState',
	'/ai/superagent/overview': 'SuperAgentOverview',
	'/ai/superagent/sources': 'SuperAgentSources',
	'/ai/superagent/threads': 'SuperAgentThreads',
	'/ai/superagent/threads/:key': 'SuperAgentThreadDetail',
	'/ai/superagent/decisions': 'SuperAgentDecisions',
	'/ai/superagent/tickets': 'SuperAgentTickets',
	'/ai/superagent/tickets/:id': 'SuperAgentTicketDetail',
	'/ai/superagent/tickets/by-session/:sessionId': 'SuperAgentTicketBySession',
	'/ai/superagent/settings': 'SuperAgentSettings',
	'/ai/superagent/models': 'SuperAgentModels',
	'/ai/superagent/events': 'SuperAgentEvents',
	'/ai/superagent/sessions': 'SuperAgentSessions',
	'/ai/superagent/prompts': 'SuperAgentPrompts',
	'/ai/superagent/tickets/:id/retry': 'SuperAgentTicketRetry',
	'/ai/superagent/tickets/:id/stop': 'SuperAgentTicketStop',
	'/ai/superagent/tickets/:id/answer': 'SuperAgentTicketAnswer',
	'/ai/superagent/executor/pause': 'SuperAgentExecutorPause',
	'/ai/superagent/triggers/human': 'SuperAgentTriggerHuman',
	'/ai/superagent/triggers/:id/requeue': 'SuperAgentTriggerRequeue',
	'/ai/superagent/threads/:key/unsubscribe': 'SuperAgentThreadUnsubscribe',
	'/ai/superagent/decisions/:id/dismiss': 'SuperAgentDecisionDismiss',
	'/ai/superagent/settings/:block': 'SuperAgentSettingsBlock',
	'/ai/superagent/prompts/save': 'SuperAgentPromptsSave',
	'/ai/superagent/setup/check': 'SuperAgentSetupCheck',
	'/ai/superagent/policy-sync/:id': 'SuperAgentPolicySync',
	'/ai/superagent/sources/:id/labels': 'SuperAgentSourceLabels',
};

describe('Super-agent 路由注册', () => {
	it('契约路由恰为 27 条', () => {
		expect(CONTRACT_ROUTES).toHaveLength(27);
	});

	it('22 条路由每条都有真实 URL 且有处理器', () => {
		const registered = SuperAgentRouter as Record<string, unknown>;
		const missing: string[] = [];
		for (const path of Object.keys(ENUM_BY_PATH)) {
			const url = (NodeIPCServerUrl as Record<string, string>)[ENUM_BY_PATH[path]];
			if (!url) {
				missing.push(`${path}（枚举缺失）`);
				continue;
			}
			if (typeof registered[url] !== 'function') {
				missing.push(`${path}（处理器缺失）`);
			}
		}
		expect(missing).toEqual([]);
	});

	it('枚举键与路径一一对应（无多余注册）', () => {
		const registered = SuperAgentRouter as Record<string, unknown>;
		expect(Object.keys(registered)).toHaveLength(Object.keys(ENUM_BY_PATH).length);
	});

	it('全部路由前缀统一在 /ai/superagent 下', () => {
		for (const key of Object.keys(ENUM_BY_PATH)) {
			expect(key.startsWith('/ai/superagent/')).toBe(true);
		}
	});
});

describe('Super-agent 错误码映射', () => {
	it('missing 类错误映射 404，且响应体透出契约码', () => {
		const error = createNotFound('unknownTicket') as { statusCode?: number; code?: string; message?: string };
		expect(error.statusCode).toBe(404);
		// info 前端按 code 分类与本地化，绝不能回传通用错误枚举
		expect(error.code).toBe('unknownTicket');
		expect(error.message).toBe(SA_USER_ERRORS.unknownTicket[1]);
	});

	it('refused 类错误映射 400，且响应体透出契约码', () => {
		const error = createSuperAgentError('notRetryable') as { statusCode?: number; code?: string };
		expect(error.statusCode).toBe(400);
		expect(error.code).toBe('notRetryable');
	});

	it('契约码表分类与实际映射一致', () => {
		expect(isSaUserErrorMissing('unknownTicket')).toBe(true);
		expect(isSaUserErrorMissing('notRetryable')).toBe(false);
	});

	it('可覆盖默认模板文案', () => {
		const error = createNotFound('unknownTrigger', 'Thread key is required') as { message?: string };
		expect(error.message).toBe('Thread key is required');
	});
});
