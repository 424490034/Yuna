/**
 * ask 表单 HTML 构建器：把 DOM 树归约为分组、区块与字段。
 */
import type {
	ChoiceField,
	ChoiceOption,
	FormBlock,
	FormField,
	FormSection,
	FormSpan,
	FormSpanStyle,
	HtmlForm,
} from './types';
import { appendSpan, normalizeSpans, spansText } from './spans';

/** DOM 节点最小结构 */
export interface DomNode {
	/** 节点类型：1 元素，3 文本，8 注释 */
	nodeType: number;
	/** 子节点 */
	childNodes: Iterable<DomNode>;
}

/** DOM 元素最小结构 */
export interface DomElement extends DomNode {
	/** 标签名（小写） */
	localName: string;
	/** 元素 id */
	id: string;
	/** 子元素 */
	children: Iterable<DomElement>;
	/** 属性读取 */
	getAttribute: (name: string) => string | null;
	/** 属性存在判断 */
	hasAttribute: (name: string) => boolean;
	/** 后代匹配 */
	querySelectorAll: (selector: string) => Iterable<DomElement>;
	/** 最近祖先匹配 */
	closest: (selector: string) => DomElement | null;
	/** 父元素 */
	parentElement: DomElement | null;
	/** 文本内容 */
	textContent: string | null;
	/** 外部 HTML */
	outerHTML: string;
}

/** 解析根（document 或 form 元素） */
export interface FormRoot {
	/** 子节点 */
	childNodes: Iterable<DomNode>;
	/** 后代匹配 */
	querySelectorAll: (selector: string) => Iterable<DomElement>;
}

/** 节点类型常量 */
const NODE_ELEMENT = 1;
const NODE_TEXT = 3;
const NODE_COMMENT = 8;

/** 完全跳过的标签 */
const SKIPPED: Record<string, true> = {
	button: true,
	head: true,
	iframe: true,
	link: true,
	meta: true,
	noscript: true,
	script: true,
	style: true,
	template: true,
	title: true,
};

/** 块级标签 */
const BLOCK: Record<string, true> = {
	address: true,
	article: true,
	aside: true,
	blockquote: true,
	dd: true,
	details: true,
	div: true,
	dl: true,
	dt: true,
	figure: true,
	figcaption: true,
	footer: true,
	header: true,
	li: true,
	main: true,
	nav: true,
	p: true,
	section: true,
};

/** 标题标签 */
const HEADING: Record<string, true> = {
	h1: true,
	h2: true,
	h3: true,
	h4: true,
	h5: true,
	h6: true,
	summary: true,
};

/** 标签到行内样式的映射 */
const STYLE_OF: Record<string, FormSpanStyle> = {
	b: 'strong',
	code: 'code',
	em: 'em',
	i: 'em',
	kbd: 'code',
	samp: 'code',
	strong: 'strong',
	tt: 'code',
};

/** 不生成字段的 input 类型 */
const IGNORED_INPUTS: Record<string, true> = {
	button: true,
	file: true,
	image: true,
	reset: true,
	submit: true,
};

/** 控件选择器 */
const CONTROL_SELECTOR = 'input, select, textarea';

/** 判断元素节点 */
function isElement(node: DomNode): node is DomElement {
	return node.nodeType === NODE_ELEMENT;
}

/** 判断文本节点 */
function isText(node: DomNode): node is DomNode & { data: string } {
	return node.nodeType === NODE_TEXT;
}

/** 把可迭代对象转数组 */
function toArray<T>(items: Iterable<T>): T[] {
	return Array.from(items);
}

/** 表单构建器 */
export class FormBuilder {
	/** 解析根 */
	readonly #root: FormRoot;
	/** 分组列表 */
	readonly #sections: FormSection[] = [];
	/** 字段列表 */
	readonly #fields: FormField[] = [];
	/** 隐藏字段 */
	readonly #hidden: [string, string][] = [];
	/** 单选/复选分组缓存 */
	readonly #groups = new Map<
		string,
		{ field: ChoiceField; section: FormSection; block: Extract<FormBlock, { kind: 'field' }> }
	>();
	/** label[for] 索引 */
	readonly #labelFor = new Map<string, DomElement>();
	/** 当前分组 */
	#section: FormSection = { title: [], blocks: [], fieldset: false };
	/** 行内缓冲 */
	#inline: FormSpan[] = [];
	/** fieldset 嵌套深度 */
	#fieldsetDepth = 0;

	constructor(root: FormRoot) {
		this.#root = root;
		this.#sections.push(this.#section);
	}

	/** 构建表单模型 */
	build(): HtmlForm {
		const ids = new Set<string>();
		for (const control of this.#root.querySelectorAll(CONTROL_SELECTOR)) {
			if (control.id) {
				ids.add(control.id);
			}
		}
		for (const label of this.#root.querySelectorAll('label')) {
			const target = label.getAttribute('for');
			if (target && ids.has(target) && !this.#labelFor.has(target)) {
				this.#labelFor.set(target, label);
			}
		}
		this.#children(this.#root);
		this.#flush(false);
		for (const field of this.#fields) {
			if (field.kind !== 'choice' || field.options.length === 0) {
				continue;
			}
			// info 所有选择题（含 select）默认保留“其他”自由输入，已有 Other 选项时不再追加
			field.other = !field.options.some((option) => /^\s*other\b/i.test(spansText(option.label)));
		}
		return {
			sections: this.#sections.filter(
				(section) => section.blocks.length > 0 || section.title.length > 0,
			),
			fields: this.#fields,
			hidden: this.#hidden,
		};
	}

	/** 遍历子节点 */
	#children(node: FormRoot | DomNode, style?: FormSpanStyle): void {
		for (const child of node.childNodes) {
			this.#walk(child, style);
		}
	}

	/** 处理单个节点 */
	#walk(node: DomNode, style: FormSpanStyle | undefined): void {
		if (node.nodeType === NODE_COMMENT) {
			return;
		}
		if (isText(node)) {
			appendSpan(this.#inline, node.data, style);
			return;
		}
		if (!isElement(node)) {
			return;
		}
		const tag = node.localName;
		if (SKIPPED[tag]) {
			return;
		}
		switch (tag) {
			case 'br':
				appendSpan(this.#inline, '\n', undefined);
				return;
			case 'hr':
				this.#flush(false);
				return;
			case 'input':
			case 'select':
			case 'textarea':
				this.#control(node, undefined);
				return;
			case 'label':
				this.#label(node, style);
				return;
			case 'fieldset':
				this.#fieldset(node);
				return;
			case 'legend':
				this.#flush(false);
				this.#children(node, style);
				this.#flush(true);
				return;
			case 'ul':
			case 'ol':
				this.#list(node, tag === 'ol');
				return;
			case 'pre':
				this.#flush(false);
				this.#section.blocks.push({
					kind: 'pre',
					text: (node.textContent ?? '').replace(/^\n/, '').trimEnd(),
				});
				return;
			case 'table':
				this.#table(node);
				return;
			case 'img': {
				const src = node.getAttribute('src')?.trim();
				if (!src) {
					return;
				}
				this.#flush(false);
				this.#section.blocks.push({
					kind: 'image',
					src,
					alt: (node.getAttribute('alt') ?? '').trim(),
				});
				return;
			}
			case 'svg':
				this.#flush(false);
				this.#section.blocks.push({
					kind: 'svg',
					markup: restoreSvgElementCase(node.outerHTML),
					alt: svgTitle(node),
				});
				return;
			default:
				break;
		}
		if (HEADING[tag]) {
			this.#flush(false);
			this.#children(node, style);
			this.#flush(true);
			return;
		}
		if (BLOCK[tag]) {
			this.#flush(false);
			this.#children(node, style);
			this.#flush(false);
			return;
		}
		this.#children(node, STYLE_OF[tag] ?? style);
	}

	/** 输出行内缓冲为文本区块 */
	#flush(heading: boolean): void {
		const spans = normalizeSpans(this.#inline);
		this.#inline = [];
		if (spans.length > 0) {
			this.#section.blocks.push({ kind: 'text', spans, heading });
		}
	}

	/** 提取元素的行内文本（跳过控件） */
	#spansOf(element: DomElement): FormSpan[] {
		const spans: FormSpan[] = [];
		const visit = (node: DomNode, style: FormSpanStyle | undefined): void => {
			if (node.nodeType === NODE_COMMENT) {
				return;
			}
			if (isText(node)) {
				appendSpan(spans, node.data, style);
				return;
			}
			if (!isElement(node)) {
				return;
			}
			const tag = node.localName;
			if (SKIPPED[tag] || tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'svg') {
				return;
			}
			if (tag === 'br') {
				appendSpan(spans, '\n', undefined);
				return;
			}
			if (tag === 'img') {
				appendSpan(spans, node.getAttribute('alt') ?? '', style);
				return;
			}
			if (BLOCK[tag] || HEADING[tag]) {
				appendSpan(spans, ' ', undefined);
			}
			for (const child of node.childNodes) {
				visit(child, STYLE_OF[tag] ?? style);
			}
		};
		for (const child of element.childNodes) {
			visit(child, undefined);
		}
		return normalizeSpans(spans);
	}

	/** 处理 label：包住控件时把标签文本分给控件 */
	#label(label: DomElement, style: FormSpanStyle | undefined): void {
		const target = label.getAttribute('for');
		if (target && this.#labelFor.get(target) === label) {
			return;
		}
		const controls = toArray(label.querySelectorAll(CONTROL_SELECTOR));
		if (controls.length === 0) {
			this.#children(label, style);
			return;
		}
		this.#flush(false);
		const spans = this.#spansOf(label);
		for (const control of controls) {
			this.#control(control, spans);
		}
	}

	/** 处理 fieldset：顶层开新分组，嵌套只保留标题 */
	#fieldset(fieldset: DomElement): void {
		this.#flush(false);
		const legend = toArray(fieldset.children).find((child) => child.localName === 'legend');
		if (this.#fieldsetDepth > 0) {
			if (legend) {
				this.#walk(legend, undefined);
			}
		} else {
			this.#startSection(legend ? this.#spansOf(legend) : [], true);
		}
		this.#fieldsetDepth += 1;
		for (const child of fieldset.childNodes) {
			if (child !== legend) {
				this.#walk(child, undefined);
			}
		}
		this.#flush(false);
		this.#fieldsetDepth -= 1;
		if (this.#fieldsetDepth === 0) {
			this.#startSection([], false);
		}
	}

	/** 切换分组，空分组直接复用 */
	#startSection(title: FormSpan[], fieldset: boolean): void {
		if (this.#section.blocks.length === 0 && this.#section.title.length === 0) {
			this.#section.title = title;
			this.#section.fieldset = fieldset;
			return;
		}
		this.#section = { title, blocks: [], fieldset };
		this.#sections.push(this.#section);
	}

	/** 处理列表：含控件的列表按流式排版 */
	#list(list: DomElement, ordered: boolean): void {
		this.#flush(false);
		if (toArray(list.querySelectorAll(CONTROL_SELECTOR)).length > 0) {
			this.#children(list);
			this.#flush(false);
			return;
		}
		const items = toArray(list.children)
			.filter((child) => child.localName === 'li')
			.map((item) => this.#spansOf(item))
			.filter((spans) => spans.length > 0);
		if (items.length > 0) {
			this.#section.blocks.push({ kind: 'list', items, ordered });
		}
	}

	/** 处理表格：纯内容表格输出区块，含控件表格逐格处理字段 */
	#table(table: DomElement): void {
		this.#flush(false);
		const rows = toArray(table.querySelectorAll('tr')).filter(
			(row) => row.closest('table') === table,
		);
		const cellsOf = (row: DomElement): DomElement[] =>
			toArray(row.children).filter(
				(cell) => cell.localName === 'td' || cell.localName === 'th',
			);
		if (toArray(table.querySelectorAll(CONTROL_SELECTOR)).length === 0) {
			const cells = rows.map((row) => cellsOf(row).map((cell) => this.#spansOf(cell)));
			let headerRows = 0;
			while (
				headerRows < rows.length &&
				(rows[headerRows]?.closest('thead') !== null ||
					cellsOf(rows[headerRows] as DomElement).every((cell) => cell.localName === 'th'))
			) {
				headerRows += 1;
			}
			if (cells.some((row) => row.length > 0)) {
				this.#section.blocks.push({ kind: 'table', rows: cells, headerRows });
			}
			return;
		}
		let header: FormSpan[][] = [];
		for (const row of rows) {
			const cells = cellsOf(row);
			if (
				cells.every((cell) => cell.localName === 'th') &&
				toArray(row.querySelectorAll(CONTROL_SELECTOR)).length === 0
			) {
				header = cells.map((cell) => this.#spansOf(cell));
				continue;
			}
			const text: FormSpan[] = [];
			for (const cell of cells) {
				if (toArray(cell.querySelectorAll(CONTROL_SELECTOR)).length > 0) {
					continue;
				}
				const spans = this.#spansOf(cell);
				if (spans.length === 0) {
					continue;
				}
				if (text.length > 0) {
					appendSpan(text, ' · ', undefined);
				}
				for (const span of spans) {
					appendSpan(text, span.text, span.style);
				}
			}
			if (text.length > 0) {
				this.#section.blocks.push({ kind: 'text', spans: text, heading: false });
			}
			cells.forEach((cell, column) => {
				for (const control of cell.querySelectorAll(CONTROL_SELECTOR)) {
					const own = control.closest('label');
					const spans =
						own && contains(cell, own) ? this.#spansOf(own) : this.#spansOf(cell);
					this.#control(control, spans.length > 0 ? spans : (header[column] ?? []));
				}
			});
		}
	}

	/** 控件自身之外的标签：label[for]，其次 aria-label/title */
	#detachedLabel(control: DomElement): FormSpan[] {
		const label = control.id ? this.#labelFor.get(control.id) : undefined;
		if (label) {
			return this.#spansOf(label);
		}
		const text = control.getAttribute('aria-label') ?? control.getAttribute('title');
		return text ? normalizeSpans([{ text }]) : [];
	}

	/** 处理单个控件 */
	#control(control: DomElement, wrapping: FormSpan[] | undefined): void {
		this.#flush(false);
		const label =
			wrapping && wrapping.length > 0 ? wrapping : this.#detachedLabel(control);
		const name = control.getAttribute('name') ?? '';
		const required = control.hasAttribute('required');
		const tag = control.localName;
		if (tag === 'select') {
			const multi = control.hasAttribute('multiple');
			const options: ChoiceOption[] = toArray(control.querySelectorAll('option')).map(
				(option) => {
					const text = (option.textContent ?? '').replace(/\s+/g, ' ').trim();
					return {
						value: option.getAttribute('value') ?? text,
						label: [{ text }],
						checked: option.hasAttribute('selected'),
						disabled: option.hasAttribute('disabled'),
					};
				},
			);
			if (!multi && !options.some((option) => option.checked)) {
				const first = options.find((option) => !option.disabled);
				if (first) {
					first.checked = true;
				}
			}
			this.#addField({
				kind: 'choice',
				name,
				multi,
				select: true,
				other: false,
				label,
				options,
				required,
			});
			return;
		}
		if (tag === 'textarea') {
			this.#addField({
				kind: 'text',
				name,
				type: 'textarea',
				multiline: true,
				label: label.length > 0 ? label : this.#nameLabel(name),
				value: (control.textContent ?? '').replace(/^\r?\n/, ''),
				placeholder: control.getAttribute('placeholder') ?? '',
				required,
				minLength: numberAttr(control, 'minlength'),
				maxLength: numberAttr(control, 'maxlength'),
				rows: numberAttr(control, 'rows') ?? 4,
			});
			return;
		}
		const type = (control.getAttribute('type') ?? 'text').toLowerCase();
		if (IGNORED_INPUTS[type]) {
			return;
		}
		const value = control.getAttribute('value');
		if (type === 'hidden') {
			if (name) {
				this.#hidden.push([name, value ?? '']);
			}
			return;
		}
		if (type === 'radio' || type === 'checkbox') {
			const option: ChoiceOption = {
				value: value ?? 'on',
				label: label.length > 0 ? label : [{ text: value ?? name }],
				checked: control.hasAttribute('checked'),
				disabled: control.hasAttribute('disabled'),
			};
			const key = `${type}\0${name}`;
			const group = this.#groups.get(key);
			if (group) {
				group.field.options.push(option);
				group.field.required ||= required;
				if (group.section === this.#section && this.#section.blocks.at(-1) !== group.block) {
					group.block.optionsEnd = this.#section.blocks.length;
				}
				return;
			}
			const field: ChoiceField = {
				kind: 'choice',
				name,
				multi: type === 'checkbox',
				select: false,
				other: false,
				label: [],
				options: [option],
				required,
			};
			this.#groups.set(key, {
				field,
				section: this.#section,
				block: this.#addField(field),
			});
			return;
		}
		this.#addField({
			kind: 'text',
			name,
			type,
			multiline: false,
			label: label.length > 0 ? label : this.#nameLabel(name),
			value: value ?? '',
			placeholder: control.getAttribute('placeholder') ?? '',
			required,
			min: numberAttr(control, 'min'),
			max: numberAttr(control, 'max'),
			pattern: control.getAttribute('pattern') ?? undefined,
			minLength: numberAttr(control, 'minlength'),
			maxLength: numberAttr(control, 'maxlength'),
			rows: 1,
		});
	}

	/** 无标签时用字段名兜底：`sentry_dsn` → `sentry dsn` */
	#nameLabel(name: string): FormSpan[] {
		return name ? [{ text: name.replace(/[_-]+/g, ' ') }] : [];
	}

	/** 追加字段并返回所在区块 */
	#addField(field: FormField): Extract<FormBlock, { kind: 'field' }> {
		const block: Extract<FormBlock, { kind: 'field' }> = { kind: 'field', field };
		this.#fields.push(field);
		this.#section.blocks.push(block);
		return block;
	}
}

/** 判断祖先是否包含目标元素（逐级向上比较父元素） */
function contains(ancestor: DomElement, target: DomElement): boolean {
	let current: DomElement | null = target;
	while (current) {
		if (current === ancestor) {
			return true;
		}
		current = current.parentElement;
	}
	return false;
}

/** 读取数字属性，非法或空值返回 undefined */
function numberAttr(
	element: { getAttribute: (name: string) => string | null },
	name: string,
): number | undefined {
	const raw = element.getAttribute(name);
	if (raw === null || raw.trim() === '') {
		return undefined;
	}
	const value = Number(raw);
	return Number.isFinite(value) ? value : undefined;
}

/** SVG 元素名大小写映射：解析器会把驼峰标签名压成小写，需按规范恢复 */
const SVG_ELEMENT_CASE: Record<string, string> = {
	lineargradient: 'linearGradient',
	radialgradient: 'radialGradient',
	clippath: 'clipPath',
	foreignobject: 'foreignObject',
	textpath: 'textPath',
	animatemotion: 'animateMotion',
	animatetransform: 'animateTransform',
	feblend: 'feBlend',
	fecolormatrix: 'feColorMatrix',
	fecomponenttransfer: 'feComponentTransfer',
	fecomposite: 'feComposite',
	feconvolvematrix: 'feConvolveMatrix',
	fediffuselighting: 'feDiffuseLighting',
	fedisplacementmap: 'feDisplacementMap',
	fedistantlight: 'feDistantLight',
	fedropshadow: 'feDropShadow',
	feflood: 'feFlood',
	fefunca: 'feFuncA',
	fefuncb: 'feFuncB',
	fefuncg: 'feFuncG',
	fefuncr: 'feFuncR',
	fegaussianblur: 'feGaussianBlur',
	feimage: 'feImage',
	femerge: 'feMerge',
	femergenode: 'feMergeNode',
	femorphology: 'feMorphology',
	feoffset: 'feOffset',
	fepointlight: 'fePointLight',
	fespecularlighting: 'feSpecularLighting',
	fespotlight: 'feSpotLight',
	fetile: 'feTile',
	feturbulence: 'feTurbulence',
};

/** 恢复 SVG 标签名大小写（渐变/裁剪/滤镜等驼峰元素，SVG 大小写敏感） */
function restoreSvgElementCase(markup: string): string {
	return markup.replace(/<(\/?)([a-zA-Z][\w:-]*)/g, (match, slash: string, name: string) => {
		const canonical = SVG_ELEMENT_CASE[name.toLowerCase()];
		return canonical ? `<${slash}${canonical}` : match;
	});
}

/** SVG 的可访问名称：aria-label，其次 <title> */
function svgTitle(node: {
	getAttribute: (name: string) => string | null;
	children: Iterable<{ localName: string; textContent: string | null }>;
}): string {
	const label = node.getAttribute('aria-label');
	if (label) {
		return label.trim();
	}
	for (const child of node.children) {
		if (child.localName === 'title') {
			return (child.textContent ?? '').replace(/\s+/g, ' ').trim();
		}
	}
	return '';
}