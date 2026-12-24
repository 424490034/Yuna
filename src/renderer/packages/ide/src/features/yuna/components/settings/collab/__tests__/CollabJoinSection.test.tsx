/**
 * guest 加入区域写权限入口：v3 展示、提交调用、loading 禁用、错误文案与授权状态。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { CollabGuestView, CollabRoomView } from '../../../../../../../../agent-chat/src/types/collabTypes';
import { CollabJoinSection } from '../../../../../../../../agent-chat/src/components/settings/collab/CollabJoinSection';

/** 已加入房间 */
const room: CollabRoomView = {
	roomId: 'room_1',
	hostId: 'host_1',
	sessionId: 'thread-1',
	scope: 'session',
	readOnly: true,
	participants: 2,
	entryCount: 3,
	snapshotDigest: '0'.repeat(64),
	baseSeq: 1,
	nextSeq: 4,
	relayEnabled: true,
	relayStatus: 'connected',
};

/** 远端 guest */
const guest: CollabGuestView = {
	guestId: 'guest_1',
	displayName: 'guest',
	readOnly: true,
	entryCount: 3,
	lastSeq: 3,
	relayGuest: true,
};

/** 渲染加入区域 */
function renderSection(overrides?: Partial<ComponentProps<typeof CollabJoinSection>>) {
	const props: ComponentProps<typeof CollabJoinSection> = {
		guestRoom: room,
		guest,
		roomId: '',
		displayName: '',
		passphrase: '',
		relayUrl: '',
		relayToken: '',
		loading: false,
		onChangeRoomId: () => undefined,
		onChangeDisplayName: () => undefined,
		onChangePassphrase: () => undefined,
		onChangeRelayUrl: () => undefined,
		onChangeRelayToken: () => undefined,
		writeToken: 'write-secret',
		writeTokenVisible: true,
		writeTokenLoading: false,
		writeTokenGranted: false,
		writeTokenSubmitted: false,
		writeTokenError: null,
		onChangeWriteToken: () => undefined,
		onSubmitWriteToken: () => undefined,
		onJoin: () => undefined,
		onLeave: () => undefined,
		...overrides,
	};
	return render(
		<I18nProvider>
			<CollabJoinSection {...props} />
		</I18nProvider>,
	);
}

describe('CollabJoinSection write token', () => {
	it('v3 远端 guest 展示密码输入与提交按钮', () => {
		renderSection();
		const input = screen.getByLabelText('写令牌');
		expect(input).toHaveAttribute('type', 'password');
		expect(input).toHaveValue('write-secret');
		expect(screen.getByRole('button', { name: '提交写令牌' })).toBeInTheDocument();
	});

	it('提交时调用处理器', () => {
		const onSubmitWriteToken = jest.fn();
		renderSection({ onSubmitWriteToken });
		fireEvent.click(screen.getByRole('button', { name: '提交写令牌' }));
		expect(onSubmitWriteToken).toHaveBeenCalledTimes(1);
	});

	it('提交中禁用输入与按钮并展示提交状态', () => {
		renderSection({ writeTokenLoading: true });
		expect(screen.getByLabelText('写令牌')).toBeDisabled();
		const button = screen.getByRole('button', { name: '提交写令牌' });
		expect(button).toBeDisabled();
		expect(button).toHaveTextContent('提交中…');
	});

	it('展示安全错误文案', () => {
		renderSection({ writeTokenError: '写令牌提交失败，请确认令牌后重试' });
		expect(screen.getByText('写令牌提交失败，请确认令牌后重试')).toBeInTheDocument();
	});

	it('已获得写权限时隐藏输入并展示授权状态', () => {
		renderSection({ writeTokenGranted: true, writeToken: '' });
		expect(screen.queryByLabelText('写令牌')).not.toBeInTheDocument();
		expect(screen.getByText('已获得写权限')).toBeInTheDocument();
	});

	it('不满足 v3 条件时不展示写权限入口', () => {
		renderSection({ writeTokenVisible: false });
		expect(screen.queryByText('写权限')).not.toBeInTheDocument();
	});
});

describe('CollabJoinSection key preload', () => {
	it('预取中展示加载提示', () => {
		renderSection({ guest: null, guestRoom: null, preloadStatus: 'loading' });
		expect(screen.getByText('正在预取协作密钥...')).toBeInTheDocument();
	});

	it('预取成功展示已预载提示', () => {
		renderSection({ guest: null, guestRoom: null, preloadStatus: 'ready' });
		expect(screen.getByText('协作密钥已预载')).toBeInTheDocument();
	});

	it('预取失败降级提示并允许重试', () => {
		const onRetryPreload = jest.fn();
		renderSection({ guest: null, guestRoom: null, preloadStatus: 'failed', onRetryPreload });
		expect(
			screen.getByText('自动预载密钥失败，请手动输入房间口令后加入'),
		).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: '重试预载' }));
		expect(onRetryPreload).toHaveBeenCalledTimes(1);
	});
});
