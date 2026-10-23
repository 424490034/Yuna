/**
 * 工具权限规则的轻量 glob 匹配（纯函数，无 IO）。
 * 供规则内容匹配（toolPermissionRuleEngine.ruleContentMatches）复用。
 */

/**
 * 轻量 glob 匹配（支持 * ? ** [seq] [!seq]，忽略大小写）。
 * 采用 minimatch nocase+dot 语义：单 '*'/'?' 不跨越路径分隔符 '/'（单段匹配），
 * 双星 '**' 跨目录段（后随分隔符时可匹配零个目录段）；规则匹配场景（路径/命令）够用且零依赖。
 */
export function globMatch(pattern: string, value: string): boolean {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i] ?? '';
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        // info '**' 跨目录段：'**/' 吞并分隔符（可匹配零段），独立 '**' 匹配任意字符
        if (pattern[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else {
        // info 单 '*' 不跨 '/'（minimatch 单段语义，防止 allow 规则意外放行多段路径）
        re += '[^/]*';
      }
    } else if (ch === '?') {
      // info 单 '?' 不跨 '/'（minimatch 单段语义）
      re += '[^/]';
    } else if (ch === '[') {
      const close = pattern.indexOf(']', i + 1);
      if (close === -1) {
        re += '\\[';
      } else {
        let seq = pattern.slice(i + 1, close);
        const negated = seq.startsWith('!');
        if (negated) seq = seq.slice(1);
        re += `[${negated ? '^' : ''}${seq.replace(/[\\\]]/g, '\\$&')}]`;
        i = close;
      }
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`, 'i').test(value);
}
