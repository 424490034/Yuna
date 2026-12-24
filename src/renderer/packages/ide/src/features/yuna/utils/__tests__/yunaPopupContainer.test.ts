import { getYunaPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';

describe('getYunaPopupContainer', () => {
	// 触发节点位于作用域内时返回最近的 yuna 作用域容器
	it('返回触发节点最近的 .yuna-scope 容器', () => {
		const outer = document.createElement('div');
		outer.className = 'yuna-scope';
		const inner = document.createElement('div');
		inner.className = 'yuna-scope';
		const trigger = document.createElement('button');
		inner.appendChild(trigger);
		outer.appendChild(inner);
		document.body.appendChild(outer);

		expect(getYunaPopupContainer(trigger)).toBe(inner);

		outer.remove();
	});

	// 触发节点不在作用域内时回退 document.body
	it('触发节点不在作用域内时回退 body', () => {
		const trigger = document.createElement('button');
		document.body.appendChild(trigger);

		expect(getYunaPopupContainer(trigger)).toBe(document.body);

		trigger.remove();
	});

	// 未传入触发节点时回退 document.body
	it('无触发节点时回退 body', () => {
		expect(getYunaPopupContainer()).toBe(document.body);
		expect(getYunaPopupContainer(null)).toBe(document.body);
	});
});
