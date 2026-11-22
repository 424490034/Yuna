#!/usr/bin/env node

// 校验 docs/openapi 下 OpenAPI 规范的结构完整性
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

// 仓库根目录
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 规范目录
const SPEC_DIR = path.join(ROOT, 'docs', 'openapi');
// 支持的 HTTP 方法
const HTTP_METHODS = new Set([
  'get',
  'put',
  'post',
  'delete',
  'patch',
  'options',
  'head',
  'trace',
]);

// 收集错误信息
const errors = [];

// 判断是否为普通对象
const isRecord = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// 拼接错误位置
const at = (file, location) => `${path.relative(ROOT, file)}: ${location}`;

// 递归收集 YAML 规范文件
const collectSpecFiles = (directory) => {
  const files = [];
  if (!fs.existsSync(directory)) {
    return files;
  }
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSpecFiles(target));
    } else if (/\.ya?ml$/i.test(entry.name)) {
      files.push(target);
    }
  }
  return files;
};

// 解析本地 JSON Pointer
const resolveLocalRef = (doc, ref) => {
  if (ref === '#') {
    return doc;
  }
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    return undefined;
  }
  const segments = ref
    .slice(2)
    .split('/')
    .map((item) => decodeURIComponent(item).replace(/~1/g, '/').replace(/~0/g, '~'));
  let current = doc;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0) {
        return undefined;
      }
      current = current[index];
    } else if (isRecord(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) {
        return undefined;
      }
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
};

// 递归校验本地 $ref 是否可解析
const checkRefs = (node, doc, file, location) => {
  if (Array.isArray(node)) {
    node.forEach((item, index) => checkRefs(item, doc, file, `${location}[${index}]`));
    return;
  }
  if (!isRecord(node)) {
    return;
  }
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#')) {
    if (resolveLocalRef(doc, node.$ref) === undefined) {
      errors.push(`${at(file, location)} 存在未解析的 $ref: ${node.$ref}`);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    checkRefs(value, doc, file, `${location}.${key}`);
  }
};

// 读取参数的实际定义
const readParameter = (doc, parameter) => {
  if (!isRecord(parameter)) {
    return null;
  }
  if (typeof parameter.$ref === 'string') {
    const resolved = resolveLocalRef(doc, parameter.$ref);
    return isRecord(resolved) ? resolved : null;
  }
  return parameter;
};

// 读取路径模板中的参数名
const readTemplateParams = (pathKey) => {
  const names = [];
  const pattern = /\{([^}]+)\}/g;
  let match = pattern.exec(pathKey);
  while (match) {
    if (match[1]) {
      names.push(match[1]);
    }
    match = pattern.exec(pathKey);
  }
  return names;
};

// 校验单个操作的路径参数
const checkPathParameters = (doc, file, pathKey, pathItem, operation) => {
  const templateParams = readTemplateParams(pathKey);
  const declared = [];
  const candidates = [
    ...(Array.isArray(pathItem.parameters) ? pathItem.parameters : []),
    ...(Array.isArray(operation.parameters) ? operation.parameters : []),
  ];
  for (const candidate of candidates) {
    const parameter = readParameter(doc, candidate);
    if (!parameter || parameter.in !== 'path') {
      continue;
    }
    if (typeof parameter.name !== 'string') {
      errors.push(`${at(file, pathKey)} 路径参数缺少 name`);
      continue;
    }
    declared.push(parameter.name);
    if (parameter.required !== true) {
      errors.push(`${at(file, pathKey)} 路径参数必须 required: true: ${parameter.name}`);
    }
    if (!isRecord(parameter.schema)) {
      errors.push(`${at(file, pathKey)} 路径参数缺少 schema: ${parameter.name}`);
    }
  }
  for (const name of templateParams) {
    if (!declared.includes(name)) {
      errors.push(
        `${at(file, pathKey)} 缺少路径参数声明: ${name}`,
      );
    }
  }
  for (const name of declared) {
    if (!templateParams.includes(name)) {
      errors.push(
        `${at(file, pathKey)} 声明了模板中不存在的路径参数: ${name}`,
      );
    }
  }
};

// 校验响应对象
const checkResponses = (file, pathKey, method, operation) => {
  if (!isRecord(operation.responses) || Object.keys(operation.responses).length === 0) {
    errors.push(`${at(file, `${pathKey}.${method}`)} 缺少 responses`);
  }
};

// 校验单个规范文件
const checkSpecFile = (file, operationIds) => {
  let doc;
  try {
    doc = parseYaml(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    errors.push(`${path.relative(ROOT, file)}: YAML 解析失败: ${error.message}`);
    return 0;
  }
  if (!isRecord(doc)) {
    errors.push(`${path.relative(ROOT, file)}: 规范根节点必须为对象`);
    return 0;
  }
  if (typeof doc.openapi !== 'string' || !/^3\.1(?:\.\d+)?$/.test(doc.openapi)) {
    errors.push(`${path.relative(ROOT, file)}: openapi 必须为 3.1.x`);
  }
  if (!isRecord(doc.info)) {
    errors.push(`${path.relative(ROOT, file)}: 缺少 info 对象`);
  } else {
    if (typeof doc.info.title !== 'string' || !doc.info.title.trim()) {
      errors.push(`${path.relative(ROOT, file)}: info.title 不能为空`);
    }
    if (typeof doc.info.version !== 'string' || !doc.info.version.trim()) {
      errors.push(`${path.relative(ROOT, file)}: info.version 不能为空`);
    }
  }
  if (!isRecord(doc.paths) || Object.keys(doc.paths).length === 0) {
    errors.push(`${path.relative(ROOT, file)}: paths 不能为空`);
    return 0;
  }

  let operationCount = 0;
  for (const [pathKey, pathItem] of Object.entries(doc.paths)) {
    if (!pathKey.startsWith('/')) {
      errors.push(`${at(file, pathKey)} 路径必须以 / 开头`);
    }
    if (!isRecord(pathItem)) {
      errors.push(`${at(file, pathKey)} 路径项必须为对象`);
      continue;
    }
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.has(method)) {
        continue;
      }
      operationCount += 1;
      if (!isRecord(operation)) {
        errors.push(`${at(file, `${pathKey}.${method}`)} 操作必须为对象`);
        continue;
      }
      if (typeof operation.operationId !== 'string' || !operation.operationId.trim()) {
        errors.push(`${at(file, `${pathKey}.${method}`)} 缺少 operationId`);
      } else if (operationIds.has(operation.operationId)) {
        errors.push(
          `${at(file, `${pathKey}.${method}`)} operationId 重复: ${operation.operationId}`,
        );
      } else {
        operationIds.add(operation.operationId);
      }
      checkPathParameters(doc, file, pathKey, pathItem, operation);
      checkResponses(file, pathKey, method, operation);
    }
  }
  checkRefs(doc, doc, file, '$');
  return operationCount;
};

// 执行校验并输出结果
const main = () => {
  const files = collectSpecFiles(SPEC_DIR);
  if (files.length === 0) {
    console.error(`未找到 OpenAPI 规范: ${path.relative(ROOT, SPEC_DIR)}`);
    process.exit(1);
  }
  const operationIds = new Set();
  let operationCount = 0;
  for (const file of files) {
    operationCount += checkSpecFile(file, operationIds);
  }
  if (errors.length > 0) {
    errors.forEach((item) => console.error(`- ${item}`));
    console.error(`\nOpenAPI 校验失败：${errors.length} 个问题`);
    process.exit(1);
  }
  console.log(
    `OpenAPI 校验通过：${files.length} 个文件，${operationCount} 个操作，${operationIds.size} 个 operationId`,
  );
};

main();
