// info JSDoc 签名生成器 — 将工具 inputSchema 转换为 JSDoc 函数签名
// info tool_inspect 返回该签名作为文档；tool_invoke 在拒绝时回传该签名让模型自纠错
// info 对齐 cherry-studio meta/formatJsDoc.ts

type PropertySchema = Record<string, unknown>;

type InputSchema = {
  type?: string;
  properties?: Record<string, PropertySchema>;
  required?: string[];
};

// info 将 JSON Schema 类型映射为 JSDoc 类型字符串
function jsonSchemaTypeToJs(schemaType: unknown): string {
  if (typeof schemaType !== 'string') {
    return '*';
  }

  switch (schemaType) {
    case 'string':
      return 'string';
    case 'number':
    case 'integer':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'array':
      return 'Array';
    case 'object':
      return 'Object';
    default:
      return '*';
  }
}

// info 将单个属性 schema 转换为 JSDoc 参数类型字符串
function schemaToParamType(prop: PropertySchema): string {
  const enumValues = prop.enum as unknown[] | undefined;
  // info 枚举类型直接列出所有可选值
  if (Array.isArray(enumValues) && enumValues.length > 0) {
    return enumValues.map((v) => JSON.stringify(v)).join('|');
  }

  const typeValue = prop.type;

  // info 联合类型（type 数组）逐个映射后拼接
  if (Array.isArray(typeValue)) {
    return typeValue.map((t) => jsonSchemaTypeToJs(t)).join('|');
  }

  if (typeValue === 'array') {
    // info JSDoc 中数组类型保持简单，避免 item 类型噪声
    return 'Array';
  }

  return jsonSchemaTypeToJs(typeValue);
}

// info 嵌套对象最大递归深度，防止深层 schema 指数膨胀
const MAX_NESTING_DEPTH = 5;

// info 递归追加对象属性的 @param 注释行
function appendPropertyParams(
  lines: string[],
  properties: Record<string, PropertySchema>,
  required: Set<string>,
  prefix: string,
  depth: number = 0,
): void {
  if (depth >= MAX_NESTING_DEPTH) return;
  // info 属性名按字母序排列，保证输出确定性
  const propNames = Object.keys(properties).sort((a, b) => a.localeCompare(b));

  for (const propName of propNames) {
    const prop = properties[propName];
    const isReq = required.has(propName);
    const jsType = schemaToParamType(prop);

    // info 必填属性用 params.x，可选属性用 [params.x]
    const paramPath = isReq ? `${prefix}.${propName}` : `[${prefix}.${propName}]`;

    // info 取描述首行，避免多行描述破坏 JSDoc 结构
    const propDesc =
      typeof prop.description === 'string' ? prop.description.trim().split('\n')[0] : '';
    const suffix = isReq ? (propDesc ? `${propDesc} (required)` : '(required)') : propDesc;

    if (suffix) {
      lines.push(` * @param {${jsType}} ${paramPath} - ${suffix}`);
    } else {
      lines.push(` * @param {${jsType}} ${paramPath}`);
    }

    // info 递归处理嵌套对象属性
    if ((prop.type as string) === 'object' && prop.properties) {
      const nestedProps = prop.properties as Record<string, PropertySchema>;
      const nestedRequired = new Set<string>(
        Array.isArray(prop.required) ? (prop.required as string[]) : [],
      );
      appendPropertyParams(lines, nestedProps, nestedRequired, `${prefix}.${propName}`, depth + 1);
    }

    // info 递归处理数组元素的对象属性
    if ((prop.type as string) === 'array' && prop.items) {
      const items = prop.items as PropertySchema;
      if ((items.type as string) === 'object' && items.properties) {
        const itemProps = items.properties as Record<string, PropertySchema>;
        const itemRequired = new Set<string>(
          Array.isArray(items.required) ? (items.required as string[]) : [],
        );
        appendPropertyParams(lines, itemProps, itemRequired, `${prefix}.${propName}[]`, depth + 1);
      }
    }
  }
}

// info 从工具 schema 生成 JSDoc 函数签名
// info 镜像 mcphub 的 inspect 输出风格，便于模型理解参数结构
export function schemaToJSDoc(toolName: string, description: string | undefined, inputSchema: unknown): string {
  const schema =
    (inputSchema as InputSchema | undefined) && typeof inputSchema === 'object'
      ? (inputSchema as InputSchema)
      : undefined;

  const desc = (description || toolName).trim() || toolName;

  const required = new Set<string>(Array.isArray(schema?.required) ? schema?.required : []);
  const properties = schema?.properties ?? {};

  const lines: string[] = [];
  lines.push('/**');
  lines.push(` * ${desc}`);

  if (Object.keys(properties).length > 0) {
    lines.push(' *');
    lines.push(' * @param {Object} params - Parameters');
    appendPropertyParams(lines, properties, required, 'params');
  }

  lines.push(' */');
  lines.push(`function ${toolName}(params) {}`);

  return lines.join('\n');
}
