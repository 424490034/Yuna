/**
 * 分段用例：结构化工具结果携带的 mediaPath/displayTargets 应透传到活动行/工具卡分段。
 */
import { segmentAssistantContentUnified } from '../../../../../../agent-chat/src/utils/agentChatSegments';

/** 构造结构化助手载荷（单工具结果） */
function buildPayload(part: Record<string, unknown>): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'tool', toolUseId: 'tu-1', success: true, ...part }],
  });
}

describe('segmentAssistantContentUnified 媒体字段透传', () => {
  it('探索类（read）图片结果把媒体字段附加到活动行', () => {
    const content = buildPayload({
      name: 'read',
      args: { path: 'shots/cover.png' },
      result: '图片 shots/cover.png（image/png）已加载到上下文。',
      mediaPath: '/ws/shots/cover.png',
      displayTargets: ['shots/cover.png'],
    });
    const segments = segmentAssistantContentUnified(content);
    const activity = segments.find((seg) => seg.type === 'activity');
    expect(activity).toBeDefined();
    if (activity?.type === 'activity') {
      expect(activity.mediaPath).toBe('/ws/shots/cover.png');
      expect(activity.displayTargets).toEqual(['shots/cover.png']);
    }
  });

  it('非探索类工具把媒体字段附加到工具卡分段', () => {
    const content = buildPayload({
      name: 'CustomMediaTool',
      args: {},
      result: 'done',
      mediaPath: '/ws/clip/demo.mp4',
      displayTargets: ['clip/demo.mp4'],
    });
    const segments = segmentAssistantContentUnified(content);
    const toolCall = segments.find((seg) => seg.type === 'tool_call');
    expect(toolCall).toBeDefined();
    if (toolCall?.type === 'tool_call') {
      expect(toolCall.mediaPath).toBe('/ws/clip/demo.mp4');
      expect(toolCall.displayTargets).toEqual(['clip/demo.mp4']);
    }
  });

  it('无媒体字段时分段不带媒体属性', () => {
    const content = buildPayload({
      name: 'read',
      args: { path: 'src/index.ts' },
      result: '文件内容',
    });
    const segments = segmentAssistantContentUnified(content);
    const activity = segments.find((seg) => seg.type === 'activity');
    expect(activity).toBeDefined();
    if (activity?.type === 'activity') {
      expect(activity.mediaPath).toBeUndefined();
      expect(activity.displayTargets).toBeUndefined();
    }
  });
});
