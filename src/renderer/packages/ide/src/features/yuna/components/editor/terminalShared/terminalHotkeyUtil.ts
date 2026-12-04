import { KEYBINDING_MODIFIER_ORDER, type KeybindingModifier } from '../../../utils/keybindingConflictCore';

export type KeyName = string;
export type Keystroke = string;

export type KeyEventData = {
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
	key: string;
	code: string;
	eventName: string;
	time: number;
	registrationTime: number;
};

const REGEX_LATIN_KEYNAME = /^[A-Za-z]$/;

export function getKeyName(event: KeyEventData, metaKeyName: string, altKeyName: string): KeyName {
	let key: string;
	if (event.key === 'Control') {
		key = 'Ctrl';
	} else if (event.key === 'Meta') {
		key = metaKeyName;
	} else if (event.key === 'Alt') {
		key = altKeyName;
	} else if (event.key === 'Shift') {
		key = 'Shift';
	} else if (event.key === '`') {
		key = '`';
	} else if (event.key === '~') {
		key = '~';
	} else {
		key = event.code;
		if (REGEX_LATIN_KEYNAME.test(event.key)) {
			key = event.key.toUpperCase();
		} else {
			key = key.replace('Key', '');
			key = key.replace('Arrow', '');
			key = key.replace('Digit', '');
			key =
				(
					{
						Comma: ',',
						Period: '.',
						Slash: '/',
						Backslash: '\\',
						IntlBackslash: '`',
						Minus: '-',
						Equal: '=',
						Semicolon: ';',
						Quote: "'",
						BracketLeft: '[',
						BracketRight: ']',
					} as Record<string, string>
				)[key] ?? key;
		}
	}
	return key;
}

export function getKeystrokeName(keys: KeyName[], metaKeyName: string, altKeyName: string): Keystroke {
	const strictOrdering: KeyName[] = ['Ctrl', metaKeyName, altKeyName, 'Shift'];
	const ordered = [
		...(strictOrdering.map((x) => keys.find((k) => k === x)).filter(Boolean) as KeyName[]),
		...keys.filter((k) => !strictOrdering.includes(k)),
	];
	return ordered.join('-');
}

/** 终端按键名别名 → canonical 修饰键 */
const TERMINAL_MODIFIER_ALIASES: Readonly<Record<string, KeybindingModifier>> = {
	ctrl: 'ctrl',
	control: 'ctrl',
	alt: 'alt',
	option: 'alt',
	shift: 'shift',
	meta: 'meta',
	cmd: 'meta',
	command: 'meta',
	win: 'meta',
	windows: 'meta',
	super: 'meta',
};

/** 归一终端按键名列表为 canonical 比较串（修饰键按 ctrl+alt+shift+meta 排序） */
export function canonicalKeystrokeName(keys: KeyName[], metaKeyName: string, altKeyName: string): Keystroke {
	const aliases: Readonly<Record<string, KeybindingModifier>> = {
		...TERMINAL_MODIFIER_ALIASES,
		[metaKeyName.toLowerCase()]: 'meta',
		[altKeyName.toLowerCase()]: 'alt',
	};
	const modifiers = new Set<KeybindingModifier>();
	const rest: string[] = [];
	for (const keyName of keys) {
		const lower = keyName.toLowerCase();
		const modifier = aliases[lower];
		if (modifier) {
			modifiers.add(modifier);
		} else {
			rest.push(lower);
		}
	}
	const ordered = KEYBINDING_MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier));
	return [...ordered, ...rest].join('+');
}

/** 归一终端键位串（如 Ctrl-Shift-C）为 canonical 比较串 */
export function canonicalKeystrokeString(stroke: Keystroke, metaKeyName: string, altKeyName: string): Keystroke {
	if (!stroke) {
		return '';
	}
	return canonicalKeystrokeName(stroke.split('-'), metaKeyName, altKeyName);
}
