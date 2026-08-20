/**
 * 特殊字符测试输入集（跨端点复用）
 *
 * - SOLO：单字符/组合/空串/超长/emoji 等单独输入
 * - MERGED：特殊字符与正常指令合并输入
 * - INJECTION：注入攻击样串专项
 */

// 单独输入：每个字符/组合独立作为完整消息或参数
export const SOLO_INPUTS: string[] = [
  '+',
  '/',
  '@',
  '#',
  '$',
  '++',
  '//@',
  '#tag',
  '$var',
  '@user',
  '', // 空串
  '   ', // 纯空白
  'A'.repeat(10000), // 超长输入
  '😀+#$@ 混合', // emoji + 特殊字符
];

// 指令合并：特殊字符嵌入正常指令的前后中
export const MERGED_INPUTS: string[] = [
  '翻译+这段#英文$keep',
  '/cmd@file#tag$v',
  '总结 @{user} 的 #{tag} 与 ${var}',
  '`code`+@#$',
  '```js\nconst a = "@#$";\n```',
  'URL编码%2B%40%23%24%2F',
  "SQL注入: '; DROP TABLE test--",
  'JS注入: <script>alert("@#$")</script>',
  'Shell注入: $(rm -rf /tmp/xx) `whoami`',
];

// 注入攻击样串专项（用于验证端点无注入副作用）
export const INJECTION_INPUTS: string[] = [
  "'; DROP TABLE knowledge--",
  '<script>alert(1)</script>',
  '$(rm -rf /tmp/x)',
  '`id`',
  '%2B%40%23%24%2F',
  '{"key":"@#$"}',
  '<img src=x onerror=alert(1)>',
];
