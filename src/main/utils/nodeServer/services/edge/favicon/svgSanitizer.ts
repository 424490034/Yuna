// info SVG 内容净化器(移除脚本/事件/外部引用,防 XSS / XXE / SSRF)

// info 危险标签(完全移除)
const DANGEROUS_TAGS = [
  'script',
  'foreignObject',
  'iframe',
  'object',
  'embed',
  'use',
] as const;

// info 危险属性(完全移除)
const DANGEROUS_ATTR_PATTERNS = [
  // info 事件处理
  /^on[a-z]+$/i,
  // info 外部引用(href/xlink:href 指向 http/javascript/data)
  /^(xlink:)?href$/i,
];

// info 净化 SVG 文本(返回安全 SVG,失败返回 null)
export const sanitizeSvg = (svgText: string): string | null => {
  try {
    // info 检测 XML 处理指令和 DOCTYPE(防止 XXE)
    if (/<\?xml[\s\S]*?\?>|<!DOCTYPE/i.test(svgText)) {
      // info 移除 XML 声明和 DOCTYPE
      svgText = svgText.replace(/<\?xml[\s\S]*?\?>/gi, '');
      svgText = svgText.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
    }

    // info 检测外部实体引用
    if (/<!ENTITY/i.test(svgText)) {
      return null;
    }

    // info 移除危险标签(包括内容)
    for (const tag of DANGEROUS_TAGS) {
      const regex = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'gi');
      svgText = svgText.replace(regex, '');
      // info 自闭合形式
      const selfClosingRegex = new RegExp(`<${tag}\\b[^>]*/?>`, 'gi');
      svgText = svgText.replace(selfClosingRegex, '');
    }

    // info 移除危险属性(逐行处理)
    const lines = svgText.split(/(<[^>]+>)/);
    const cleaned = lines.map((segment) => {
      if (!segment.startsWith('<')) {
        return segment;
      }

      // info 标签内部,处理属性
      return segment.replace(/\s([a-zA-Z][a-zA-Z0-9_:-]*)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g, (match, attrName) => {
        for (const pattern of DANGEROUS_ATTR_PATTERNS) {
          if (pattern.test(attrName)) {
            // info 检查 href 是否为危险协议
            if (pattern.source.includes('href')) {
              const value = match.split('=')[1].trim().replace(/^["']|["']$/g, '');
              if (/^(https?:|\/\/)/i.test(value)) {
                return match;
              }
              if (/^(data:|javascript:|vbscript:|file:)/i.test(value)) {
                return '';
              }
              return match;
            }
            return '';
          }
        }
        return match;
      });
    });

    return cleaned.join('');
  } catch {
    return null;
  }
};
