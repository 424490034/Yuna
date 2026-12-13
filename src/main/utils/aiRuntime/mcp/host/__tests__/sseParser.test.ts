/**
 * sseParser 单测：keep-alive 注释行回调不产出事件，正常事件解析不受影响。
 */
import { readSseEvents } from '../sseParser';

/** 把字符串包成流 */
function streamOf(text: string): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	return new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encoder.encode(text));
			controller.close();
		},
	});
}

describe('readSseEvents keep-alive 注释', () => {
	it('注释行回调 onComment 且不产出事件', async () => {
		const comments: string[] = [];
		const events: string[] = [];
		for await (const event of readSseEvents(streamOf(': ping\ndata: hello\n\n'), undefined, {
			onComment: (comment) => comments.push(comment),
		})) {
			events.push(event.data);
		}
		expect(comments).toEqual(['ping']);
		expect(events).toEqual(['hello']);
	});

	it('未提供回调时保持原有忽略语义', async () => {
		const events: string[] = [];
		for await (const event of readSseEvents(streamOf(': keep-alive\n\ndata: hi\n\n'))) {
			events.push(event.data);
		}
		expect(events).toEqual(['hi']);
	});
});
