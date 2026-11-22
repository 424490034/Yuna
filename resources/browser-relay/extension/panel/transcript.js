// info 侧边栏对话记录：把消息与工具结果折叠成可渲染的时间线条目
// info 只做数据投影，文本与样式由视图层决定
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.transcript = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 工具调用展示名称 */
  function toolVerb(name) {
    switch (name) {
      case 'browser':
        return '浏览器操作';
      case 'bash':
      case 'terminal':
        return '终端命令';
      case 'read':
        return '读取文件';
      case 'edit':
        return '编辑文件';
      case 'search':
        return '搜索';
      default:
        return typeof name === 'string' && name !== '' ? name : '工具调用';
    }
  }

  /** 描述一步工具调用，优先使用可读参数 */
  function describeTool(name, args) {
    var verb = toolVerb(name);
    var input = args && typeof args === 'object' ? args : {};
    if (typeof input.command === 'string' && input.command !== '') {
      return '运行 ' + input.command.split('\n')[0].slice(0, 80);
    }
    if (typeof input.url === 'string' && input.url !== '') {
      return verb + ' ' + input.url;
    }
    if (typeof input.selector === 'string' && input.selector !== '') {
      return verb + ' ' + input.selector;
    }
    if (typeof input.path === 'string' && input.path !== '') {
      return verb + ' ' + input.path;
    }
    return verb;
  }

  /** 归一化一条输入消息 */
  function normalizeEntry(raw, index) {
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var role = typeof raw.role === 'string' ? raw.role : 'system';
    var text = typeof raw.text === 'string' ? raw.text : '';
    var name = typeof raw.name === 'string' ? raw.name : undefined;
    var status = raw.status === 'running' || raw.status === 'error' ? raw.status : 'done';
    return {
      id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : 'entry-' + String(index),
      role: role,
      text: text,
      name: name,
      args: raw.args && typeof raw.args === 'object' ? raw.args : undefined,
      status: status,
      at: typeof raw.at === 'number' ? raw.at : index,
    };
  }

  /** 归一化整份记录 */
  function normalizeEntries(entries) {
    if (!Array.isArray(entries)) {
      return [];
    }
    var result = [];
    for (var index = 0; index < entries.length; index += 1) {
      var entry = normalizeEntry(entries[index], index);
      if (entry) {
        result.push(entry);
      }
    }
    return result;
  }

  /** 把连续工具调用折叠成一章步骤 */
  function buildTranscript(entries) {
    var list = normalizeEntries(entries);
    var items = [];
    var steps = null;
    function flush() {
      if (steps && steps.rows.length > 0) {
        steps.running = steps.rows.some(function (row) {
          return row.status === 'running';
        });
        steps.stepCount = steps.rows.length;
        items.push(steps);
      }
      steps = null;
    }
    for (var index = 0; index < list.length; index += 1) {
      var entry = list[index];
      if (entry.role === 'tool') {
        if (!steps) {
          steps = { kind: 'steps', id: 'steps-' + entry.id, rows: [], running: false, stepCount: 0 };
        }
        steps.rows.push({
          kind: 'step',
          id: entry.id,
          label: describeTool(entry.name, entry.args),
          detail: entry.text,
          status: entry.status,
        });
        continue;
      }
      flush();
      if (entry.role === 'user') {
        items.push({ kind: 'user', id: entry.id, text: entry.text });
        continue;
      }
      if (entry.role === 'assistant') {
        items.push({ kind: 'reply', id: entry.id, text: entry.text, status: entry.status });
        continue;
      }
      items.push({ kind: 'notice', id: entry.id, text: entry.text, tone: entry.status === 'error' ? 'error' : 'info' });
    }
    flush();
    return items;
  }

  /** 根据记录与运行状态给出当前动作文案 */
  function liveVerb(options) {
    var state = options && typeof options === 'object' ? options : {};
    if (!state.working) {
      return '';
    }
    if (typeof state.label === 'string' && state.label !== '') {
      return state.label;
    }
    return '正在处理';
  }

  /** 汇总记录中的消息数量与工具数量 */
  function summarizeTranscript(entries) {
    var list = normalizeEntries(entries);
    var summary = { messages: 0, tools: 0, errors: 0 };
    for (var index = 0; index < list.length; index += 1) {
      if (list[index].role === 'tool') {
        summary.tools += 1;
      } else {
        summary.messages += 1;
      }
      if (list[index].status === 'error') {
        summary.errors += 1;
      }
    }
    return summary;
  }

  return {
    normalizeEntries: normalizeEntries,
    buildTranscript: buildTranscript,
    describeTool: describeTool,
    liveVerb: liveVerb,
    summarizeTranscript: summarizeTranscript,
  };
});
