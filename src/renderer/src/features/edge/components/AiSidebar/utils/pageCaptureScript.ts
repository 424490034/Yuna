import type { PageCaptureData } from '../types';

// info 整页提取脚本的安全协议白名单（与 webview 的 URL 同源策略对齐）
// info 注：此处仅做字段长度限制，URL 协议由外部 isPageCaptureSupported 校验

// info 标题数量上限
const MAX_HEADINGS = 50;
// info 表单数量上限
const MAX_FORMS = 10;
// info 区域数量上限
const MAX_REGIONS = 10;
// info 图片数量上限
const MAX_IMAGES = 30;
// info 链接数量上限
const MAX_LINKS = 50;
// info 区域文本预览最大长度（P2: 从 100 增加到 300）
const REGION_PREVIEW_LENGTH = 300;
// info 正文截断长度
const MAIN_TEXT_LIMIT = 10000;
// info HTML 截断长度
const FULL_HTML_LIMIT = 50000;
// info iframe 正文预览最大长度
const IFRAME_TEXT_LIMIT = 2000;
// info 表格提取数量上限
const MAX_TABLES = 5;
// info 表格每行最大列数
const MAX_TABLE_COLS = 20;
// info 表格最大行数
const MAX_TABLE_ROWS = 50;

// info 创建可注入 WebView 的整页提取脚本（IIFE 形式）
// info 执行后返回 PageCaptureData（不含截图）
// info 注意：
// info - 字符串字面量中的反斜杠需写为四个反斜杠 \\\\\\\\（TS 模板字符串解析后为 \\\\，JS 字符串内为 \\）
// info - 字符串字面量中的换行需写为 \\\\n（TS 模板字符串解析后为 \\n，JS 字符串内为字面字符 \\n）
export function createPageCaptureScript(): string {
  return `
(() => {
  // info 常量定义
  const MAX_HEADINGS = ${MAX_HEADINGS};
  const MAX_FORMS = ${MAX_FORMS};
  const MAX_REGIONS = ${MAX_REGIONS};
  const MAX_IMAGES = ${MAX_IMAGES};
  const MAX_LINKS = ${MAX_LINKS};
  const REGION_PREVIEW_LENGTH = ${REGION_PREVIEW_LENGTH};
  const MAIN_TEXT_LIMIT = ${MAIN_TEXT_LIMIT};
  const FULL_HTML_LIMIT = ${FULL_HTML_LIMIT};
  const IFRAME_TEXT_LIMIT = ${IFRAME_TEXT_LIMIT};
  const MAX_TABLES = ${MAX_TABLES};
  const MAX_TABLE_COLS = ${MAX_TABLE_COLS};
  const MAX_TABLE_ROWS = ${MAX_TABLE_ROWS};

  // info P1-5: Shadow DOM 穿透查询辅助函数
  // info 递归遍历所有 Shadow Root，收集匹配选择器的元素
  function querySelectorAllDeep(selector, root) {
    root = root || document;
    var results = Array.from(root.querySelectorAll(selector));
    // info 遍历当前根下所有元素，检查是否有 Shadow Root
    var allElements = root.querySelectorAll('*');
    for (var i = 0; i < allElements.length; i++) {
      var el = allElements[i];
      // info 仅对有 Shadow Root 的元素递归查询
      if (el.shadowRoot) {
        var shadowResults = querySelectorAllDeep(selector, el.shadowRoot);
        for (var j = 0; j < shadowResults.length; j++) {
          results.push(shadowResults[j]);
        }
      }
    }
    return results;
  }

  // info 提取页面元信息
  function extractPageMeta() {
    var meta = {
      title: document.title || '',
      url: document.URL || '',
      description: undefined,
      language: undefined,
      ogMeta: undefined,
      viewport: undefined,
      prefersDarkMode: undefined,
    };

    // info meta description
    var descEl = document.querySelector('meta[name="description"]');
    if (descEl) {
      var content = descEl.getAttribute('content');
      if (typeof content === 'string' && content.length > 0) {
        meta.description = content;
      }
    }

    // info html lang
    var htmlEl = document.documentElement;
    if (htmlEl) {
      var lang = htmlEl.getAttribute('lang');
      if (typeof lang === 'string' && lang.length > 0) {
        meta.language = lang;
      }
    }

    // info P2: OG 元数据提取
    var ogTitle = document.querySelector('meta[property="og:title"]');
    var ogDesc = document.querySelector('meta[property="og:description"]');
    var ogImage = document.querySelector('meta[property="og:image"]');
    var ogType = document.querySelector('meta[property="og:type"]');
    var twitterCard = document.querySelector('meta[name="twitter:card"]');
    var canonical = document.querySelector('link[rel="canonical"]');
    var keywords = document.querySelector('meta[name="keywords"]');
    var author = document.querySelector('meta[name="author"]');

    var hasOg = ogTitle || ogDesc || ogImage || ogType || twitterCard || canonical || keywords || author;
    if (hasOg) {
      meta.ogMeta = {
        ogTitle: ogTitle ? (ogTitle.getAttribute('content') || undefined) : undefined,
        ogDescription: ogDesc ? (ogDesc.getAttribute('content') || undefined) : undefined,
        ogImage: ogImage ? (ogImage.getAttribute('content') || undefined) : undefined,
        ogType: ogType ? (ogType.getAttribute('content') || undefined) : undefined,
        twitterCard: twitterCard ? (twitterCard.getAttribute('content') || undefined) : undefined,
        canonical: canonical ? (canonical.getAttribute('href') || undefined) : undefined,
        keywords: keywords ? (keywords.getAttribute('content') || undefined) : undefined,
        author: author ? (author.getAttribute('content') || undefined) : undefined,
      };
    }

    // info P2: 视口信息提取
    meta.viewport = {
      scrollX: Math.round(window.scrollX || 0),
      scrollY: Math.round(window.scrollY || 0),
      innerWidth: window.innerWidth || 0,
      innerHeight: window.innerHeight || 0,
      scrollHeight: document.documentElement ? document.documentElement.scrollHeight : 0,
    };

    // info P3: 暗色模式检测
    try {
      meta.prefersDarkMode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (e) {
      meta.prefersDarkMode = undefined;
    }

    return meta;
  }

  // info P1-8: 简易 Readability 算法 - 找到内容最密集的容器
  // info 按文本密度评分：textContent.length / innerHTML.length
  function findMainContentContainer() {
    // info 优先从语义容器中查找
    var semanticSelectors = ['article', 'main', '[role="main"]', '.content', '.article', '.post', '.entry', '#content', '#main', '#article'];
    for (var s = 0; s < semanticSelectors.length; s++) {
      var container = document.querySelector(semanticSelectors[s]);
      if (container) {
        var text = (container.textContent || '').trim();
        // info 语义容器内文本至少 200 字符才认为有效
        if (text.length >= 200) {
          return container;
        }
      }
    }

    // info 回退：遍历主要块级元素，按文本密度评分
    var candidates = document.querySelectorAll('div, section, main, article');
    var bestScore = 0;
    var bestContainer = null;

    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      var textContent = (el.textContent || '').trim();
      // info 跳过文本太短的容器
      if (textContent.length < 200) {
        continue;
      }
      var innerHtml = el.innerHTML || '';
      // info 文本密度 = 纯文本长度 / HTML 长度，越高表示内容越密集
      var density = innerHtml.length > 0 ? textContent.length / innerHtml.length : 0;
      // info 链接密度惩罚：链接文本占比越高越不像正文
      var links = el.querySelectorAll('a');
      var linkTextLen = 0;
      for (var j = 0; j < links.length; j++) {
        linkTextLen += (links[j].textContent || '').length;
      }
      var linkDensity = textContent.length > 0 ? linkTextLen / textContent.length : 0;
      // info 最终评分 = 文本密度 * (1 - 链接密度) * 文本长度权重
      var score = density * (1 - linkDensity) * Math.min(textContent.length / 1000, 3);
      if (score > bestScore) {
        bestScore = score;
        bestContainer = el;
      }
    }

    return bestContainer;
  }

  // info 提取页面正文（P1-8 增强：简易 Readability）
  function extractMainText() {
    // info 尝试从内容最密集的容器提取
    var container = findMainContentContainer();
    var text = '';
    if (container) {
      text = container.innerText || '';
    } else {
      // info 回退到 body.innerText
      text = (document.body && document.body.innerText) || '';
    }
    var cleaned = text.replace(/\\s+/g, ' ').trim();
    if (cleaned.length <= MAIN_TEXT_LIMIT) {
      return cleaned;
    }
    return cleaned.slice(0, MAIN_TEXT_LIMIT);
  }

  // info 提取页面结构大纲
  function extractOutline() {
    // info P1-5: 使用 Shadow DOM 穿透查询标题
    var headingEls = querySelectorAllDeep('h1,h2,h3,h4,h5,h6');
    var headings = [];
    for (var i = 0; i < headingEls.length && headings.length < MAX_HEADINGS; i++) {
      var el = headingEls[i];
      var level = parseInt(el.tagName.substring(1), 10);
      var text = (el.textContent || '').trim();
      if (text.length === 0) {
        continue;
      }
      headings.push({ level: level, text: text });
    }

    // info 表单列表
    var formEls = Array.from(document.querySelectorAll('form'));
    var forms = [];
    // info 敏感字段类型黑名单（不提取其 name）
    var SENSITIVE_INPUT_TYPES = ['password', 'hidden', 'file'];
    // info 敏感字段名正则黑名单
    var SENSITIVE_NAME_REGEX = /password|passwd|secret|token|csrf|otp|mfa|cvv|card|ssn|auth/i;
    for (var i = 0; i < formEls.length && forms.length < MAX_FORMS; i++) {
      var form = formEls[i];
      var action = form.getAttribute('action') || undefined;
      var method = form.getAttribute('method') || undefined;
      var inputs = Array.from(form.querySelectorAll('input,select,textarea'));
      var fieldNames = [];
      for (var j = 0; j < inputs.length; j++) {
        var input = inputs[j];
        // info 跳过敏感类型（password/hidden/file）
        var inputType = (input.getAttribute('type') || '').toLowerCase();
        if (SENSITIVE_INPUT_TYPES.indexOf(inputType) >= 0) {
          continue;
        }
        var name = input.getAttribute('name') || '';
        if (name.length === 0 || name.length > 32) {
          continue;
        }
        // info 跳过敏感字段名（含 password/token/csrf 等）
        if (SENSITIVE_NAME_REGEX.test(name)) {
          continue;
        }
        fieldNames.push(name);
      }
      forms.push({ action: action, method: method, fieldNames: fieldNames });
    }

    // info 主要区域
    var regionEls = Array.from(document.querySelectorAll('main,nav,aside,header,footer'));
    var mainRegions = [];
    for (var i = 0; i < regionEls.length && mainRegions.length < MAX_REGIONS; i++) {
      var el = regionEls[i];
      var tag = el.tagName.toLowerCase();
      var text = (el.textContent || '').replace(/\\s+/g, ' ').trim();
      var textPreview = text.length > REGION_PREVIEW_LENGTH
        ? text.slice(0, REGION_PREVIEW_LENGTH)
        : text;
      mainRegions.push({ tag: tag, textPreview: textPreview });
    }

    // info P2: 交互状态捕获
    var interactionState = {
      openDialogs: [],
      openDetails: [],
      openSelects: [],
    };

    // info 捕获打开的 dialog/modal
    var openDialogs = document.querySelectorAll('dialog[open], [role="dialog"][aria-hidden="false"], .modal.show, .modal.is-active');
    for (var i = 0; i < openDialogs.length; i++) {
      var dialog = openDialogs[i];
      var selector = dialog.id ? ('#' + dialog.id) : dialog.tagName.toLowerCase();
      interactionState.openDialogs.push(selector);
    }

    // info 捕获展开的 details 元素
    var openDetailsEls = document.querySelectorAll('details[open]');
    for (var i = 0; i < openDetailsEls.length; i++) {
      var detail = openDetailsEls[i];
      var selector = detail.id ? ('#' + detail.id) : 'details[open]';
      interactionState.openDetails.push(selector);
    }

    // info 捕获展开的 select 元素
    var openSelectEls = document.querySelectorAll('select:focus');
    for (var i = 0; i < openSelectEls.length; i++) {
      var select = openSelectEls[i];
      var selector = select.id ? ('#' + select.id) : 'select:focus';
      interactionState.openSelects.push(selector);
    }

    // info P2: 表格结构化提取
    var tables = [];
    var tableEls = querySelectorAllDeep('table');
    for (var t = 0; t < tableEls.length && tables.length < MAX_TABLES; t++) {
      var tableEl = tableEls[t];
      var caption = undefined;

      // info 提取表格标题
      var captionEl = tableEl.querySelector('caption');
      if (captionEl) {
        caption = (captionEl.textContent || '').trim();
      } else {
        var ariaLabel = tableEl.getAttribute('aria-label');
        if (ariaLabel) {
          caption = ariaLabel;
        }
      }

      // info 提取表头行
      var headerRows = [];
      var theadEl = tableEl.querySelector('thead');
      if (theadEl) {
        var trEls = theadEl.querySelectorAll('tr');
        for (var r = 0; r < trEls.length && headerRows.length < MAX_TABLE_ROWS; r++) {
          var cells = extractTableCells(trEls[r], true);
          if (cells.length > 0) {
            headerRows.push({ cells: cells });
          }
        }
      }

      // info 提取表体行
      var bodyRows = [];
      var tbodyEls = tableEl.querySelectorAll('tbody');
      if (tbodyEls.length > 0) {
        for (var b = 0; b < tbodyEls.length; b++) {
          var trEls = tbodyEls[b].querySelectorAll('tr');
          for (var r = 0; r < trEls.length && bodyRows.length < MAX_TABLE_ROWS; r++) {
            var cells = extractTableCells(trEls[r], false);
            if (cells.length > 0) {
              bodyRows.push({ cells: cells });
            }
          }
        }
      } else {
        // info 无 tbody 时直接从 table 下找 tr
        var trEls = tableEl.querySelectorAll('tr');
        for (var r = 0; r < trEls.length && bodyRows.length < MAX_TABLE_ROWS; r++) {
          // info 跳过属于 thead 的行
          if (theadEl && theadEl.contains(trEls[r])) {
            continue;
          }
          var cells = extractTableCells(trEls[r], false);
          if (cells.length > 0) {
            bodyRows.push({ cells: cells });
          }
        }
      }

      tables.push({
        caption: caption,
        headerRows: headerRows,
        bodyRows: bodyRows,
      });
    }

    return {
      headings: headings,
      forms: forms,
      mainRegions: mainRegions,
      interactionState: interactionState,
      tables: tables.length > 0 ? tables : undefined,
    };
  }

  // info 表格单元格提取辅助函数
  function extractTableCells(trEl, isHeaderContext) {
    var cells = [];
    var cellEls = trEl.querySelectorAll('td, th');
    for (var c = 0; c < cellEls.length && cells.length < MAX_TABLE_COLS; c++) {
      var cell = cellEls[c];
      var isHeader = isHeaderContext || cell.tagName.toLowerCase() === 'th';
      var colSpan = parseInt(cell.getAttribute('colspan') || '1', 10);
      var rowSpan = parseInt(cell.getAttribute('rowspan') || '1', 10);
      var text = (cell.textContent || '').trim();
      cells.push({
        text: text,
        isHeader: isHeader,
        colSpan: colSpan,
        rowSpan: rowSpan,
      });
    }
    return cells;
  }

  // info 提取资源清单
  function extractResources() {
    // info P1-5: 使用 Shadow DOM 穿透查询图片
    var imgEls = querySelectorAllDeep('img[src]');
    var images = [];
    var seenSrc = {};
    for (var i = 0; i < imgEls.length && images.length < MAX_IMAGES; i++) {
      var img = imgEls[i];
      var src = img.getAttribute('src') || '';
      if (!src || seenSrc[src]) {
        continue;
      }
      seenSrc[src] = true;
      var alt = img.getAttribute('alt') || undefined;
      images.push({ src: src, alt: alt });
    }

    // info P1-5: 使用 Shadow DOM 穿透查询链接
    var aEls = querySelectorAllDeep('a[href]');
    var links = [];
    var seenHref = {};
    for (var i = 0; i < aEls.length && links.length < MAX_LINKS; i++) {
      var a = aEls[i];
      var href = a.getAttribute('href') || '';
      if (!href || seenHref[href]) {
        continue;
      }
      if (href.indexOf('javascript:') === 0 || href.indexOf('data:') === 0) {
        continue;
      }
      seenHref[href] = true;
      var text = (a.textContent || '').trim();
      links.push({ href: href, text: text });
    }

    // info iframe 数量
    var iframeCount = document.querySelectorAll('iframe[src]').length;

    // info 样式表数量
    var stylesheetCount = document.querySelectorAll('link[rel="stylesheet"][href]').length;

    // info P1-9: 同源 iframe 内容提取
    var iframeContents = extractIframeContents();

    return {
      images: images,
      links: links,
      iframeCount: iframeCount,
      stylesheetCount: stylesheetCount,
      iframeContents: iframeContents.length > 0 ? iframeContents : undefined,
    };
  }

  // info P1-9: 提取同源 iframe 的标题和正文
  function extractIframeContents() {
    var results = [];
    var iframes = document.querySelectorAll('iframe[src]');
    for (var i = 0; i < iframes.length; i++) {
      var iframe = iframes[i];
      var src = iframe.getAttribute('src') || '';
      try {
        // info 尝试访问同源 iframe 的 contentDocument
        var doc = iframe.contentDocument || iframe.contentWindow && iframe.contentWindow.document;
        if (!doc) {
          continue;
        }
        var title = doc.title || '';
        var text = (doc.body && doc.body.innerText) || '';
        var cleaned = text.replace(/\\s+/g, ' ').trim();
        var textPreview = cleaned.length > IFRAME_TEXT_LIMIT
          ? cleaned.slice(0, IFRAME_TEXT_LIMIT)
          : cleaned;
        // info 仅当有实际内容时才记录
        if (title || textPreview) {
          results.push({ src: src, title: title, textPreview: textPreview });
        }
      } catch (e) {
        // info 跨域 iframe 会抛出 SecurityError，跳过
      }
    }
    return results;
  }

  // info P1-7: HTML 智能截断 - 扫描未闭合标签并追加闭合标签
  function smartTruncateHtml(html, limit) {
    if (html.length <= limit) {
      return html;
    }

    var truncated = html.slice(0, limit);

    // info 自闭合标签列表（不需要闭合标签）
    var voidTags = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'];

    // info 扫描所有开始标签和结束标签
    var tagRegex = /<\\/(\\w+)[^>]*>|<(\\w+)[^>]*\\/?>|<!--/g;
    var tagStack = [];
    var match;

    while ((match = tagRegex.exec(truncated)) !== null) {
      if (match[0] === '<!--') {
        // info 注释开始，跳过（注释不参与标签栈）
        continue;
      }

      if (match[1]) {
        // info 结束标签 </tag>
        var closeTag = match[1].toLowerCase();
        // info 弹出栈顶匹配的开始标签
        if (tagStack.length > 0 && tagStack[tagStack.length - 1] === closeTag) {
          tagStack.pop();
        }
      } else if (match[2]) {
        // info 开始标签 <tag> 或自闭合 <tag/>
        var openTag = match[2].toLowerCase();
        // info 判断是否自闭合
        var isSelfClosing = match[0].charAt(match[0].length - 2) === '/';
        if (!isSelfClosing && voidTags.indexOf(openTag) === -1) {
          tagStack.push(openTag);
        }
      }
    }

    // info 从截断位置向前找到最后一个完整标签的闭合位置
    // info 如果栈中有未闭合标签，从末尾追加闭合标签
    var result = truncated;
    while (tagStack.length > 0) {
      var unclosedTag = tagStack.pop();
      result += '<\\/' + unclosedTag + '>';
    }

    return result;
  }

  // info 提取完整 HTML（移除 script/style/注释，并清洗敏感字段）
  function extractFullHtml() {
    var clone = document.documentElement.cloneNode(true);
    // info 移除 script / style
    var scripts = clone.querySelectorAll('script');
    for (var i = 0; i < scripts.length; i++) {
      scripts[i].remove();
    }
    var styles = clone.querySelectorAll('style');
    for (var i = 0; i < styles.length; i++) {
      styles[i].remove();
    }
    // info 安全清洗：清空所有 input 的 value 属性（防止泄漏已输入的敏感数据）
    var inputEls = clone.querySelectorAll('input');
    for (var i = 0; i < inputEls.length; i++) {
      inputEls[i].setAttribute('value', '');
      inputEls[i].removeAttribute('checked');
    }
    // info 安全清洗：清空所有 textarea 的文本内容
    var textareaEls = clone.querySelectorAll('textarea');
    for (var i = 0; i < textareaEls.length; i++) {
      textareaEls[i].textContent = '';
    }
    // info 安全清洗：移除 type=password/hidden 的整个元素
    var sensitiveInputs = clone.querySelectorAll('input[type="password"], input[type="hidden"]');
    for (var i = 0; i < sensitiveInputs.length; i++) {
      sensitiveInputs[i].remove();
    }
    // info P3: 安全清洗增强 - 过滤 autocomplete 敏感属性的值
    var ccInputs = clone.querySelectorAll('input[autocomplete="cc-number"], input[autocomplete="cc-exp"], input[autocomplete="cc-csc"], input[autocomplete="email"], input[autocomplete="tel"], input[autocomplete="username"]');
    for (var i = 0; i < ccInputs.length; i++) {
      ccInputs[i].setAttribute('value', '');
      ccInputs[i].removeAttribute('placeholder');
    }
    // info P3: 标记 contenteditable 内容为敏感
    var editableEls = clone.querySelectorAll('[contenteditable="true"]');
    for (var i = 0; i < editableEls.length; i++) {
      editableEls[i].textContent = '[敏感内容已脱敏]';
    }
    // info 安全清洗：移除携带 token/csrf/auth 等敏感信息的 meta 标签
    var metaEls = clone.querySelectorAll('meta');
    for (var i = 0; i < metaEls.length; i++) {
      var metaName = (metaEls[i].getAttribute('name') || '').toLowerCase();
      if (/csrf|token|auth|key|secret/i.test(metaName)) {
        metaEls[i].remove();
      }
    }
    var html = clone.outerHTML || '';
    // info 移除 HTML 注释
    var cleaned = html.replace(/<!--[\\s\\S]*?-->/g, '');
    // info P1-7: 使用智能截断替代简单 slice
    return smartTruncateHtml(cleaned, FULL_HTML_LIMIT);
  }

  // info 执行提取并返回结果
  try {
    var data = {
      meta: extractPageMeta(),
      mainText: extractMainText(),
      outline: extractOutline(),
      resources: extractResources(),
      fullHtml: extractFullHtml(),
    };
    return data;
  } catch (err) {
    // info 提取失败时返回空数据，由 captureFullPage 上层处理
    return {
      meta: { title: '', url: '' },
      mainText: '',
      outline: { headings: [], forms: [], mainRegions: [] },
      resources: { images: [], links: [], iframeCount: 0, stylesheetCount: 0 },
      fullHtml: '',
      __error: err instanceof Error ? err.message : 'unknown_error',
    };
  }
})()
`;
}

// info 整页提取脚本的返回值类型（含可能的错误标记）
export interface PageCaptureScriptResult extends PageCaptureData {
  // info 提取失败时的错误信息（可选）
  __error?: string;
}
