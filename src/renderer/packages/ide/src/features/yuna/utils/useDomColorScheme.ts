import { useEffect, useState } from 'react';
import { readDomColorScheme, type EffectiveColorScheme } from '../utils/colorMode';
import { subscribeColorSchemeChange } from '../utils/themeChangeBus';

/** 跟随根节点 data-color-scheme 的响应式配色（共享主题观察器，单实例订阅） */
export function useDomColorScheme(): EffectiveColorScheme {
	const [scheme, setScheme] = useState<EffectiveColorScheme>(() => readDomColorScheme());

	useEffect(() => {
		// 同步一次当前值，随后由共享主题变更总线驱动更新
		const sync = () => {
			setScheme((current) => {
				const next = readDomColorScheme();
				return current === next ? current : next;
			});
		};
		sync();
		return subscribeColorSchemeChange(sync);
	}, []);

	return scheme;
}
