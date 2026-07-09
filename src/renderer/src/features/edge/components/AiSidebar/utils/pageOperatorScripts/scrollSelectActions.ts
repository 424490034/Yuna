// info F37-AI浏览器智能体 页面操作 IIFE 脚本 - 滚动与下拉选择操作构建器
// info 提供 executeScroll / executeSelect 的字符串片段

/**
 * 构建滚动操作执行函数的字符串片段
 *
 * 采纳 page-agent scrollVertically 语义：
 * - 指定元素时，滚动"该元素自身或其最近可滚动祖先"（而非仅 scrollIntoView），
 *   这样可滚内部容器（如弹窗内列表），而非整页跳动
 * - 仅当元素及所有祖先都不可滚动时，才回退到 scrollIntoView 把元素带入视口
 * - 指定方向时，对找到的滚动容器按方向 scrollBy，并报告边界状态
 * @returns executeScroll 函数定义字符串
 */
export function buildScrollAction(): string {
  return `
  // info 判断元素是否为可滚动容器（对齐 page-agent scrollVertically 的可滚动判定）
  function isScrollableElement(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    var style = window.getComputedStyle(el);
    var overflowY = style.overflowY;
    var overflowX = style.overflowX;
    var canY = (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && el.scrollHeight > el.clientHeight + 4;
    var canX = (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay') && el.scrollWidth > el.clientWidth + 4;
    return canY || canX;
  }

  // info 从元素开始向上找最近的可滚动祖先（含自身），最多 10 层（对齐 page-agent scrollVertically）
  function findScrollableAncestor(element) {
    var current = element;
    for (var i = 0; i < 10 && current; i++) {
      if (isScrollableElement(current)) return current;
      current = current.parentElement;
    }
    return null;
  }

  // info 对滚动容器按方向执行 scrollBy（仅触发，状态读取由调用方在 smooth 滚动完成后做）
  function scrollContainerBy(container, direction, amount) {
    var scrollX = 0;
    var scrollY = 0;
    switch (direction) {
      case 'up': scrollY = -amount; break;
      case 'down': scrollY = amount; break;
      case 'left': scrollX = -amount; break;
      case 'right': scrollX = amount; break;
      default: scrollY = amount;
    }
    container.scrollBy({ left: scrollX, top: scrollY, behavior: 'smooth' });
  }

  // info smooth 滚动完成后读取边界状态（避免立即读到滚动中途值）
  function readContainerBoundary(container, direction) {
    var afterScrollY = container.scrollTop;
    var afterScrollX = container.scrollLeft;
    var maxScrollY = container.scrollHeight - container.clientHeight;
    var maxScrollX = container.scrollWidth - container.clientWidth;
    var reachedBoundary = (
      (direction === 'down' && afterScrollY >= maxScrollY - 1) ||
      (direction === 'up' && afterScrollY <= 0) ||
      (direction === 'right' && afterScrollX >= maxScrollX - 1) ||
      (direction === 'left' && afterScrollX <= 0) ||
      (!direction && false)
    );
    return { reachedBoundary: reachedBoundary, scrollTop: afterScrollY, scrollLeft: afterScrollX };
  }

  // info 找到页面上"最佳"的可滚动容器（无元素时使用，优先选择有最大滚动内容的容器）
  function findBestScrollableContainer() {
    var allElements = document.querySelectorAll('*');
    var best = null;
    var bestArea = 0;
    for (var i = 0; i < allElements.length; i++) {
      var el = allElements[i];
      if (isScrollableElement(el)) {
        var scrollableArea = el.scrollHeight * el.scrollWidth;
        if (scrollableArea > bestArea) {
          bestArea = scrollableArea;
          best = el;
        }
      }
    }
    return best;
  }

  // info 滚动操作（采纳 page-agent scrollVertically 语义）
  async function executeScroll() {
    try {
      if (params.selector) {
        // info 定位元素，找其自身或最近可滚动祖先
        const element = findElement(params.selector);
        if (!element) {
          return createError('ELEMENT_NOT_FOUND', '目标元素未找到');
        }
        const scrollable = findScrollableAncestor(element);

        if (scrollable) {
          // info 找到可滚动容器：按方向滚动该容器（无方向时滚到元素可见）
          if (params.direction) {
            // info Bug fix: smooth 滚动是异步的，必须等待完成后再读边界状态，否则读到中途值
            scrollContainerBy(scrollable, params.direction, params.amount);
            await new Promise(function(resolve) { setTimeout(resolve, 500); });
            const result = readContainerBoundary(scrollable, params.direction);
            return {
              success: true,
              scrolledTo: (result.reachedBoundary ? '已到达边界' : params.direction + ' ' + params.amount + 'px') + '（容器内滚动）',
              scrollTarget: getElementDescription(scrollable),
              newScrollPosition: { x: Math.round(result.scrollLeft), y: Math.round(result.scrollTop) },
            };
          }
          // info 无方向：把元素滚到容器内可见（对齐 page-agent scrollIntoView element 模式）
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          await new Promise(function(resolve) { setTimeout(resolve, 500); });
          return {
            success: true,
            scrolledTo: getElementDescription(element) + '（在容器内滚到可见）',
            scrollTarget: getElementDescription(scrollable),
            newScrollPosition: { x: Math.round(scrollable.scrollLeft), y: Math.round(scrollable.scrollTop) },
          };
        }

        // info 元素及祖先都不可滚动：回退到整页 scrollIntoView（让元素进入视口）
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await new Promise(function(resolve) { setTimeout(resolve, 500); });
        return {
          success: true,
          scrolledTo: getElementDescription(element) + '（无可滚动容器，整页滚到可见）',
          newScrollPosition: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
        };
      }

      // info 无元素：先尝试找可滚动容器，找不到才整页滚动（P2 修复：支持内部 div 滚动）
      var container = findBestScrollableContainer();
      if (container && params.direction) {
        scrollContainerBy(container, params.direction, params.amount);
        await new Promise(function(resolve) { setTimeout(resolve, 500); });
        var result = readContainerBoundary(container, params.direction);
        return {
          success: true,
          scrolledTo: (result.reachedBoundary ? '已到达边界' : params.direction + ' ' + params.amount + 'px') + '（容器内滚动）',
          scrollTarget: getElementDescription(container),
          newScrollPosition: { x: Math.round(result.scrollLeft), y: Math.round(result.scrollTop) },
        };
      }

      // info 无元素且无可滚动容器：按方向整页滚动（body/documentElement 回退）
      const scrollAmount = params.amount;
      let scrollX = 0;
      let scrollY = 0;
      switch (params.direction) {
        case 'up': scrollY = -scrollAmount; break;
        case 'down': scrollY = scrollAmount; break;
        case 'left': scrollX = -scrollAmount; break;
        case 'right': scrollX = scrollAmount; break;
        default: scrollY = scrollAmount;
      }
      window.scrollBy({ left: scrollX, top: scrollY, behavior: 'smooth' });
      await new Promise(function(resolve) { setTimeout(resolve, 500); });

      // info 检查是否到达边界（与容器分支判定一致：用 <=0 和 >= max-1 避免亚像素误判）
      const afterScrollY = window.scrollY;
      const afterScrollX = window.scrollX;
      const maxScrollY = document.documentElement.scrollHeight - window.innerHeight;
      const maxScrollX = document.documentElement.scrollWidth - window.innerWidth;
      const reachedBoundary = (
        (params.direction === 'down' && afterScrollY >= maxScrollY - 1) ||
        (params.direction === 'up' && afterScrollY <= 0) ||
        (params.direction === 'right' && afterScrollX >= maxScrollX - 1) ||
        (params.direction === 'left' && afterScrollX <= 0)
      );

      return {
        success: true,
        scrolledTo: reachedBoundary ? '已到达边界' : params.direction + ' ' + scrollAmount + 'px',
        newScrollPosition: { x: Math.round(window.scrollX), y: Math.round(afterScrollY) },
      };
    } catch (err) {
      return createError('PAGE_NOT_SCROLLABLE', '页面不可滚动：' + (err && err.message || String(err)));
    }
  }
`;
}

/**
 * 构建下拉选择操作执行函数的字符串片段
 * @returns executeSelect 函数定义字符串
 */
export function buildSelectAction(): string {
  return `
  // info 下拉选择操作（支持原生 select 和自定义下拉组件）
  async function executeSelect() {
    const element = findElement(params.selector);
    if (!element) {
      return createError('ELEMENT_NOT_FOUND', '下拉框未找到，可能已从 DOM 移除');
    }

    // info 原生 select 元素
    if (element instanceof HTMLSelectElement) {
      if (element.multiple) {
        return createError('UNSUPPORTED_MULTIPLE', '不支持多选下拉框');
      }
      if (element.disabled) {
        return createError('ELEMENT_NOT_INTERACTIVE', '下拉框已禁用');
      }

      // info 获取可用选项
      const availableOptions = Array.from(element.options).map(function(opt) { return opt.textContent || opt.value; });
      const matchedOption = Array.from(element.options).find(function(opt) {
        return opt.value === params.value || opt.textContent === params.value;
      });

      if (!matchedOption) {
        return createError('INVALID_VALUE', '值不在可用选项中，可用选项：' + availableOptions.join(', '));
      }

      element.value = matchedOption.value;
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await waitForPageResponse();

      return {
        success: true,
        selectedElement: getElementDescription(element),
        selectedValue: params.value,
        availableOptions: availableOptions,
      };
    }

    // info 自定义下拉组件（role=combobox 或 role=listbox）
    const role = element.getAttribute('role');
    if (role === 'combobox' || role === 'listbox') {
      try {
        // info 1. 点击展开下拉列表
        element.click();
        await new Promise(function(resolve) { setTimeout(resolve, 300); });

        // info 2. 查找匹配的选项
        const optionSelector = '[role="option"], .option, li, .dropdown-item';
        const options = document.querySelectorAll(optionSelector);
        const availableOptions = [];
        let matchedOption = null;

        for (let i = 0; i < options.length; i++) {
          const opt = options[i];
          const optText = (opt.textContent || '').trim();
          if (optText) {
            availableOptions.push(optText);
            if (optText === params.value || optText.includes(params.value)) {
              matchedOption = opt;
            }
          }
        }

        if (!matchedOption) {
          return createError('INVALID_VALUE', '值不在可用选项中，可用选项：' + availableOptions.join(', '));
        }

        // info 3. 点击匹配的选项
        matchedOption.click();
        await waitForPageResponse();

        return {
          success: true,
          selectedElement: getElementDescription(element),
          selectedValue: params.value,
          availableOptions: availableOptions,
        };
      } catch (err) {
        return createError('ELEMENT_NOT_INTERACTIVE', '自定义下拉操作失败：' + (err && err.message || String(err)));
      }
    }

    return createError('ELEMENT_NOT_INTERACTIVE', '元素不是下拉框');
  }
`;
}
