/**
 * speechText.test — 朗读 Markdown 清洗
 * @jest-environment node
 */
import { toSpeechText } from '../speechText'

describe('toSpeechText', () => {
  it('移除围栏代码与行内标记，保留可读文字', () => {
    const text = toSpeechText('## 标题\n\n**加粗** 和 `代码`\n\n```ts\nconst a = 1\n```\n[链接](https://example.com)')

    expect(text).toBe('标题 加粗 和 代码 链接')
  })

  it('空文本返回空串', () => {
    expect(toSpeechText('')).toBe('')
  })
})
