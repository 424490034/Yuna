/** DSH action-card Markdown 围栏规则回归。 */
import { firstDshActionCardProposal, extractDshActionCardFences } from '../dshActionCardFence';

describe('DSH action-card fence', () => {
  it('按语言首词识别 action-card，并支持 tilde 与 CRLF', () => {
    expect(extractDshActionCardFences('x\n```action-card\n{"a":1}\n```')).toEqual(['{"a":1}']);
    expect(extractDshActionCardFences('~~~ACTION-CARD title\r\n{"b":2}\r\n~~~')).toEqual(['{"b":2}']);
    expect(extractDshActionCardFences('```json\n{}\n```')).toEqual([]);
  });

  it('忽略引用与四空格缩进围栏，保留未闭合围栏到文本末尾', () => {
    expect(extractDshActionCardFences('> ```action-card\n> {}\n> ```')).toEqual([]);
    expect(extractDshActionCardFences('    ```action-card\n    {}\n    ```')).toEqual([]);
    expect(extractDshActionCardFences('```action-card\n{"open":true}')).toEqual(['{"open":true}']);
  });

  it('列表项围栏只移除列表内容列缩进并按内容列识别闭合行', () => {
    expect(extractDshActionCardFences('1. Step\n   ```action-card\n   {"a":1}\n   ```')).toEqual(['{"a":1}']);
  });

  it('返回第一张有效卡片，忽略空标题、空简介和坏 JSON', () => {
    expect(firstDshActionCardProposal('```action-card\n{}\n```\n```action-card\n{"action":"x","title":" T ","brief":" B ","details":{"a":1}}\n```')).toEqual({
      action: 'x', title: 'T', brief: 'B', details: { a: 1 },
    });
  });
});
