// info 侧边栏输入框：标签上下文拼装、标签回读、斜杠命令解析与发送方式判定
// info 标签上下文使用固定标签与授权说明，保证提示词可被模型与面板双向识别
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.composer = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 用户主动添加标签时写入提示词的授权说明 */
  var TAB_AUTHORIZATION = '以上标签页由用户主动添加并授权操作，可以在其中执行浏览器动作。';

  /** 转义属性值中的特殊字符 */
  function escapeAttribute(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /** 还原属性值中的转义字符 */
  function unescapeAttribute(value) {
    return String(value)
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  /** 视口尺寸文案 */
  function viewportText(viewport) {
    if (!viewport || typeof viewport.width !== 'number' || typeof viewport.height !== 'number') {
      return '';
    }
    if (viewport.width <= 0 || viewport.height <= 0) {
      return '';
    }
    return Math.round(viewport.width) + 'x' + Math.round(viewport.height);
  }

  /** 把一个标签上下文转成提示词标签；缺失目标时返回空串 */
  function tabContextTag(tab) {
    if (!tab || typeof tab.target !== 'string' || tab.target === '') {
      return '';
    }
    var parts = ['<chrome-tab', 'target="' + escapeAttribute(tab.target) + '"'];
    if (typeof tab.url === 'string' && tab.url !== '') {
      parts.push('url="' + escapeAttribute(tab.url) + '"');
    }
    if (typeof tab.title === 'string' && tab.title !== '') {
      parts.push('title="' + escapeAttribute(tab.title) + '"');
    }
    var viewport = viewportText(tab.viewport);
    if (viewport !== '') {
      parts.push('viewport="' + viewport + '"');
    }
    return parts.join(' ') + '/>';
  }

  /** 组装完整提示词：标签、授权说明与用户输入 */
  function composePrompt(tags, text) {
    var body = typeof text === 'string' ? text : '';
    var valid = (Array.isArray(tags) ? tags : []).filter(function (tag) {
      return typeof tag === 'string' && tag !== '';
    });
    if (valid.length === 0) {
      return body;
    }
    return valid.join('\n') + '\n' + TAB_AUTHORIZATION + '\n\n' + body;
  }

  /** 从属性文本中读取一个属性值 */
  function readAttribute(source, name) {
    var pattern = new RegExp(name + '="([^"]*)"');
    var match = pattern.exec(source);
    return match ? unescapeAttribute(match[1]) : undefined;
  }

  /** 从提示词回读标签列表与用户输入 */
  function parsePrompt(prompt) {
    var source = typeof prompt === 'string' ? prompt : '';
    var tabs = [];
    var rest = source;
    var tagPattern = /^<chrome-tab\s+([^>]*?)\/>\s*\n/;
    for (;;) {
      var match = tagPattern.exec(rest);
      if (!match) {
        break;
      }
      var target = readAttribute(match[1], 'target');
      if (typeof target === 'string' && target !== '') {
        tabs.push({
          target: target,
          url: readAttribute(match[1], 'url') || '',
          title: readAttribute(match[1], 'title') || '',
          viewport: readAttribute(match[1], 'viewport') || '',
        });
      }
      rest = rest.slice(match[0].length);
    }
    if (tabs.length === 0) {
      return { tabs: tabs, text: source };
    }
    if (rest.indexOf(TAB_AUTHORIZATION + '\n\n') === 0) {
      rest = rest.slice(TAB_AUTHORIZATION.length + 2);
    }
    return { tabs: tabs, text: rest };
  }

  /** 解析输入：斜杠命令或普通提示词 */
  function parseComposerInput(text) {
    var source = typeof text === 'string' ? text : '';
    var trimmed = source.trim();
    if (trimmed === '') {
      return { kind: 'empty', text: '' };
    }
    var match = /^\/([A-Za-z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
    if (!match) {
      return { kind: 'prompt', text: source };
    }
    return {
      kind: 'command',
      name: match[1].toLowerCase(),
      args: typeof match[2] === 'string' ? match[2].trim() : '',
      text: source,
    };
  }

  /** 判定提交行为：空、会话运行中插入指令或普通发送 */
  function classifySubmit(text, working) {
    var trimmed = typeof text === 'string' ? text.trim() : '';
    if (trimmed === '') {
      return 'empty';
    }
    return working === true ? 'steer' : 'send';
  }

  /** 在草稿末尾追加一段文本，自动补分隔空格 */
  function appendDraft(draft, addition) {
    var base = typeof draft === 'string' ? draft : '';
    var next = typeof addition === 'string' ? addition : '';
    if (base === '') {
      return next;
    }
    if (next === '') {
      return base;
    }
    return base.replace(/\s+$/, '') + ' ' + next;
  }

  return {
    TAB_AUTHORIZATION: TAB_AUTHORIZATION,
    escapeAttribute: escapeAttribute,
    unescapeAttribute: unescapeAttribute,
    viewportText: viewportText,
    tabContextTag: tabContextTag,
    composePrompt: composePrompt,
    parsePrompt: parsePrompt,
    parseComposerInput: parseComposerInput,
    classifySubmit: classifySubmit,
    appendDraft: appendDraft,
  };
});
