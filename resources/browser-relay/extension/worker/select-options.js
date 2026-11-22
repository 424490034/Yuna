// info 浏览器中继扩展下拉选项：在页面上下文选择 select 的选项并回报结果
// info 匹配规则与主进程一致：字符串先 value 后 label，对象按 label/value/index
(function (root) {
  'use strict';

  var protocol = root.YunaRelay.protocol;

  /** 判断对象是否恰好包含一个键 */
  function hasSingleKey(value, key) {
    var keys = Object.keys(value);
    return keys.length === 1 && keys[0] === key;
  }

  /**
   * 归一化选择项
   * @param {Array<unknown>} values 模型入参
   * @returns {Array<object>} 归一化选择项
   */
  function normalizeChoices(values) {
    if (!Array.isArray(values)) {
      throw new Error('choices 必须是数组');
    }
    return values.map(function (value) {
      if (typeof value === 'string') {
        return { kind: 'string', value: value };
      }
      if (protocol.isRecord(value)) {
        if (hasSingleKey(value, 'label') && typeof value.label === 'string') {
          return { kind: 'label', value: value.label };
        }
        if (hasSingleKey(value, 'value') && typeof value.value === 'string') {
          return { kind: 'value', value: value.value };
        }
        if (hasSingleKey(value, 'index') && Number.isInteger(value.index) && value.index >= 0) {
          return { kind: 'index', value: value.index };
        }
      }
      throw new Error('select() 接受字符串、{label}、{value} 或 {index}');
    });
  }

  /** 判断选项是否命中选择项 */
  function matchesChoice(choice, option) {
    if (option.disabled === true) {
      return false;
    }
    if (choice.kind === 'index') {
      return option.index === choice.value;
    }
    if (choice.kind === 'label') {
      return option.label === choice.value;
    }
    if (choice.kind === 'value') {
      return option.value === choice.value;
    }
    return option.value === choice.value || option.label === choice.value;
  }

  /**
   * 计算命中序号
   * @param {Array<object>} choices 归一化选择项
   * @param {Array<object>} options 选项描述
   * @param {boolean} multiple 是否多选
   * @returns {{indices:Array<number>, missing:Array<string>}} 计划
   */
  function planChoices(choices, options, multiple) {
    var indices = [];
    var missing = [];
    for (var index = 0; index < choices.length; index += 1) {
      var choice = choices[index];
      var found = -1;
      for (var option = 0; option < options.length; option += 1) {
        if (matchesChoice(choice, options[option])) {
          found = options[option].index;
          break;
        }
      }
      if (found < 0) {
        missing.push(choice.kind === 'index' ? '#' + choice.value : JSON.stringify(choice.value));
        continue;
      }
      if (multiple) {
        if (indices.indexOf(found) < 0) {
          indices.push(found);
        }
      } else if (indices.length === 0) {
        indices.push(found);
      }
    }
    return { indices: indices, missing: missing };
  }

  /**
   * 生成页面内执行表达式
   * @param {string} selector 目标元素选择器
   * @param {Array<object>} choices 归一化选择项
   * @returns {string} 可直接交给 Runtime.evaluate 的表达式
   */
  function buildExpression(selector, choices) {
    return (
      '(function () {\n' +
      '  var select = document.querySelector(' + JSON.stringify(selector) + ');\n' +
      '  if (!select || select.tagName !== "SELECT") return { error: "not-select" };\n' +
      '  var options = [];\n' +
      '  for (var i = 0; i < select.options.length; i += 1) {\n' +
      '    var item = select.options[i];\n' +
      '    options.push({ index: i, label: item.label || item.text || "", value: item.value, disabled: item.disabled === true });\n' +
      '  }\n' +
      '  var choices = ' + JSON.stringify(choices) + ';\n' +
      '  var indices = [];\n' +
      '  var missing = [];\n' +
      '  for (var c = 0; c < choices.length; c += 1) {\n' +
      '    var choice = choices[c];\n' +
      '    var found = -1;\n' +
      '    for (var j = 0; j < options.length; j += 1) {\n' +
      '      var opt = options[j];\n' +
      '      if (opt.disabled === true) continue;\n' +
      '      var hit = choice.kind === "index" ? opt.index === choice.value\n' +
      '        : choice.kind === "label" ? opt.label === choice.value\n' +
      '        : choice.kind === "value" ? opt.value === choice.value\n' +
      '        : opt.value === choice.value || opt.label === choice.value;\n' +
      '      if (hit) { found = opt.index; break; }\n' +
      '    }\n' +
      '    if (found < 0) { missing.push(choice.kind === "index" ? "#" + choice.value : JSON.stringify(choice.value)); continue; }\n' +
      '    if (select.multiple) { if (indices.indexOf(found) < 0) indices.push(found); }\n' +
      '    else if (indices.length === 0) indices.push(found);\n' +
      '  }\n' +
      '  if (missing.length > 0) return { missing: missing };\n' +
      '  if (select.multiple) {\n' +
      '    for (var m = 0; m < select.options.length; m += 1) select.options[m].selected = indices.indexOf(m) >= 0;\n' +
      '  } else {\n' +
      '    select.selectedIndex = indices.length > 0 ? indices[0] : -1;\n' +
      '  }\n' +
      '  select.dispatchEvent(new Event("input", { bubbles: true }));\n' +
      '  select.dispatchEvent(new Event("change", { bubbles: true }));\n' +
      '  var selected = [];\n' +
      '  for (var n = 0; n < select.options.length; n += 1) { if (select.options[n].selected) selected.push(select.options[n].value); }\n' +
      '  return { selected: selected };\n' +
      '})()'
    );
  }

  /**
   * 执行下拉选项 RPC
   * @param {object} chromeApi Chrome 扩展 API
   * @param {object} request RPC 请求
   * @returns {Promise<Array<string>>} 选中后的值
   */
  async function run(chromeApi, request) {
    var expression = buildExpression(request.selector, normalizeChoices(request.choices));
    var response = await chromeApi.debugger.sendCommand(
      { tabId: request.tabId },
      'Runtime.evaluate',
      { expression: expression, returnByValue: true },
    );
    var value = response && response.result ? response.result.value : response && response.value;
    if (!value) {
      throw new Error('下拉选项执行没有返回结果');
    }
    if (value.error === 'not-select') {
      throw new Error('目标元素不是 select');
    }
    if (value.missing && value.missing.length > 0) {
      throw new Error('没有匹配的下拉选项：' + value.missing.join(', '));
    }
    return Array.isArray(value.selected) ? value.selected : [];
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.selectOptions = {
    normalizeChoices: normalizeChoices,
    planChoices: planChoices,
    buildExpression: buildExpression,
    run: run,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
