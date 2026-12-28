/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';
import {
	DEFAULT_AUTOFETCH,
	useGitAutofetch,
	writeAutofetchConfig,
} from '../../../../../../agent-chat/src/hooks/useGitAutofetch';
import { resetLocalStoreForTests } from '../../../../../../agent-chat/src/utils/localStore';

describe('useGitAutofetch 运行时配置同步', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
		writeAutofetchConfig(DEFAULT_AUTOFETCH);
	});

	it('设置页写入后运行中的 hook 立即拿到新配置，无需重载窗口', () => {
		const { result } = renderHook(() =>
			useGitAutofetch({ shell: undefined, workspace: null })
		);
		expect(result.current.config.mode).toBe('off');

		act(() => {
			writeAutofetchConfig({ mode: 'all', intervalSec: 60 });
		});

		expect(result.current.config).toEqual({ mode: 'all', intervalSec: 60 });
	});
});
