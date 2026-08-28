// info edgeViewFrameInspector 单测：getDocument 完整内联树登记 + 祖先链重建（f10 修复）
// info 验证：DOM.getDocument(depth:-1) 返回的完整树被递归登记，extractNodeData 能从
// info 缓存重建完整 htmlPath（此前仅登记顶层节点，祖先链常只含元素自身）。

import { EdgeViewFrameInspector, EdgeFrameInspectorDeps } from './edgeViewFrameInspector';
import { EdgeIElementData } from './types';

// info 构造伪 CDP 会话：getDocument 返回完整 DOM 树（html>body>div#app.container>button.go）
function createFakeDeps(): EdgeFrameInspectorDeps & { sendCommand: jest.Mock } {
  const sendCommand = jest.fn(async (method: string, _params?: Record<string, unknown>) => {
    switch (method) {
      case 'DOM.getDocument':
        return {
          root: {
            nodeId: 1,
            localName: 'html',
            children: [
              {
                nodeId: 2,
                localName: 'body',
                children: [
                  {
                    nodeId: 3,
                    localName: 'div',
                    attributes: ['id', 'app', 'class', 'container'],
                    children: [
                      { nodeId: 4, localName: 'button', attributes: ['class', 'go'], children: [] },
                    ],
                  },
                ],
              },
            ],
          },
        };
      case 'DOM.describeNode':
        return { node: { nodeId: 4, localName: 'button', attributes: ['class', 'go'] } };
      case 'DOM.pushNodesByBackendIdsToFrontend':
        return { nodeIds: [4] };
      case 'DOM.getBoxModel':
        return {
          model: {
            content: [0, 0, 100, 0, 100, 100, 0, 100],
            margin: [0, 0, 100, 0, 100, 100, 0, 100],
          },
        };
      case 'CSS.getMatchedStylesForNode':
        return {};
      case 'CSS.getComputedStyleForNode':
        return { computedStyle: [] };
      case 'DOM.getOuterHTML':
        return { outerHTML: '<button class="go">Go</button>' };
      default:
        return {};
    }
  });
  return { sendCommand, onEvent: undefined };
}

describe('EdgeViewFrameInspector（祖先链重建）', () => {
  test('getDocument 完整内联树递归登记，extractNodeData 重建完整 htmlPath', async () => {
    const inspector = new EdgeViewFrameInspector(createFakeDeps());
    const data: EdgeIElementData = await inspector.extractNodeData({ backendNodeId: 4 });

    // info 祖先链自根向下：html > body > div#app.container > button.go（CDP localName 为小写）
    const ancestors = data.ancestors ?? [];
    expect(ancestors.map((a) => a.tagName)).toEqual(['html', 'body', 'div', 'button']);
    expect(ancestors[2]).toMatchObject({ id: 'app', classNames: ['container'] });
    expect(ancestors[3]).toMatchObject({ classNames: ['go'] });
    expect(data.bounds).toMatchObject({ x: 0, y: 0, width: 100, height: 100 });
    expect(data.outerHTML).toBe('<button class="go">Go</button>');
  });

  test('setChildNodes 事件携带的 parentId 被正确登记', async () => {
    const deps = createFakeDeps();
    // info 覆写 getDocument：仅返回 html 根（无内联子树），祖先链完全依赖 setChildNodes 事件
    deps.sendCommand.mockImplementation(async (method: string, _params?: Record<string, unknown>) => {
      if (method === 'DOM.getDocument') {
        return { root: { nodeId: 1, localName: 'html', children: [] } };
      }
      return (createFakeDeps().sendCommand as jest.Mock)(method, _params);
    });

    let listener: ((m: string, p: unknown) => void) | undefined;
    const inspector = new EdgeViewFrameInspector({
      sendCommand: deps.sendCommand,
      onEvent: (fn) => {
        listener = fn;
      },
    });

    // info 模拟 CDP 回放 setChildNodes：parentId=1，节点为 body 子树（含 div/button）
    listener?.('DOM.setChildNodes', {
      parentId: 1,
      nodes: [
        {
          nodeId: 2,
          localName: 'body',
          children: [
            {
              nodeId: 3,
              localName: 'div',
              attributes: ['id', 'app'],
              children: [{ nodeId: 4, localName: 'button', children: [] }],
            },
          ],
        },
      ],
    });

    const data: EdgeIElementData = await inspector.extractNodeData({ backendNodeId: 4 });
    const ancestors = data.ancestors ?? [];
    expect(ancestors.map((a) => a.tagName)).toEqual(['html', 'body', 'div', 'button']);
    expect(ancestors[2]).toMatchObject({ id: 'app' });
  });
});
