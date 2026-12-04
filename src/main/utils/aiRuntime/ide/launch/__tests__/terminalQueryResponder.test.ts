// info 终端能力查询应答测试：纯函数应答、分片拼接、多查询与循环防护

import {
  respondToTerminalQueries,
  TerminalQueryResponder,
} from '../terminalQueryResponder'

it('回答 DA1、DSR 光标位置与设备状态查询', () => {
  expect(respondToTerminalQueries('\x1b[c')).toBe('\x1b[?1;2c')
  expect(respondToTerminalQueries('\x1b[0c')).toBe('\x1b[?1;2c')
  expect(respondToTerminalQueries('\x1b[>c')).toBe('\x1b[>0;10;1c')
  expect(respondToTerminalQueries('\x1b[>0c')).toBe('\x1b[>0;10;1c')
  expect(respondToTerminalQueries('\x1b[6n')).toBe('\x1b[1;1R')
  expect(respondToTerminalQueries('\x1b[5n')).toBe('\x1b[0n')
})

it('OSC 10/11 颜色查询按请求的终止符回复', () => {
  expect(respondToTerminalQueries('\x1b]11;?\x07')).toBe('\x1b]11;rgb:0000/0000/0000\x07')
  expect(respondToTerminalQueries('\x1b]10;?\x1b\\')).toBe('\x1b]10;rgb:ffff/ffff/ffff\x1b\\')
})

it('无查询时返回空串，多个查询按出现顺序拼接回复', () => {
  expect(respondToTerminalQueries('plain output\n')).toBe('')
  expect(respondToTerminalQueries('\x1b[31mred\x1b[0m\x1b[2A')).toBe('')
  expect(respondToTerminalQueries('\x1b]11;?\x07\x1b[6n')).toBe(
    '\x1b]11;rgb:0000/0000/0000\x07\x1b[1;1R',
  )
})

it('私有 DSR 与三级设备属性查询保持静默', () => {
  expect(respondToTerminalQueries('\x1b[?6n')).toBe('')
  expect(respondToTerminalQueries('\x1b[=c')).toBe('')
})

it('有状态应答器拼接跨块的未完成查询', () => {
  const responder = new TerminalQueryResponder()
  expect(responder.feed('prompt> \x1b[')).toBe('')
  expect(responder.feed('6n')).toBe('\x1b[1;1R')
  expect(responder.feed('next \x1b]10;')).toBe('')
  expect(responder.feed('?\x07 done')).toBe('\x1b]10;rgb:ffff/ffff/ffff\x07')
})

it('回写应答自身不会被再次识别，避免响应循环', () => {
  // 各类应答字节
  const replies = [
    respondToTerminalQueries('\x1b[c'),
    respondToTerminalQueries('\x1b[>c'),
    respondToTerminalQueries('\x1b[6n'),
    respondToTerminalQueries('\x1b[5n'),
    respondToTerminalQueries('\x1b]11;?\x07'),
  ].join('')
  expect(replies.length).toBeGreaterThan(0)
  expect(respondToTerminalQueries(replies)).toBe('')
  // 次级设备属性应答单独回灌也不得再次触发
  expect(respondToTerminalQueries('\x1b[>0;10;1c')).toBe('')
})
