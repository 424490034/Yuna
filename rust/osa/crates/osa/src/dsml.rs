//! DeepSeek 偶尔不走正常的 tool_calls，把工具调用写进正文（DSML 标记）。认出来就当成真的工具调用去做，标记本身不给用户看。
//!
//!     <｜｜DSML｜｜ invoke name="message_bot">
//!     <｜｜DSML｜｜ parameter name="to" string="true">Quark</｜｜DSML｜｜ parameter>
//!     </｜｜DSML｜｜ invoke>
//!
//! 竖线的个数、空格、外面那层 calls 都不固定。认出来就当成真的工具调用去做，标记本身不给用户看。

use fancy_regex::Regex;
use serde_json::{Map, Value};
use std::sync::LazyLock;

fn tag(close: &str, name: &str) -> String {
    format!(r"<\s*{close}[｜|]+\s*DSML\s*[｜|]+\s*{name}")
}

static START: LazyLock<Regex> = LazyLock::new(|| Regex::new(&tag(r"/?\s*", "")).unwrap());
static INVOKE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r#"(?s){}(.*?)(?={}|{}|\z)"#,
        tag("", r#"invoke\s+name\s*=\s*"([^"]+)"\s*>"#),
        tag(r"/\s*", r"invoke\s*>"),
        tag("", "invoke")
    ))
    .unwrap()
});
static INVOKE_CLOSE_AT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!(r"^\s*{}", tag(r"/\s*", r"invoke\s*>"))).unwrap());
static PARAM: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r#"(?s){}(.*?){}"#,
        tag("", r#"parameter\s+name\s*=\s*"([^"]+)"(?:\s+string\s*=\s*"(true|false)")?\s*>"#),
        tag(r"/\s*", r"parameter\s*>")
    ))
    .unwrap()
});
static LAST: LazyLock<Regex> = LazyLock::new(|| Regex::new(&tag(r"/?\s*", r"[^>]*>")).unwrap());
static PARTIAL: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"^<\s*/?\s*[｜|]*\s*(?:D(?:S(?:M(?:L)?)?)?)?\s*$").unwrap());
static CLOSE: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"^<\s*/").unwrap());

/// 边收边显示时，text 里前多少个字节可以先给用户看
pub fn visible(text: &str) -> usize {
    if let Ok(Some(m)) = START.find(text) {
        return m.start();
    }
    match text.rfind('<') {
        Some(i) if PARTIAL.is_match(&text[i..]) => i,
        _ => text.len(),
    }
}

fn value(raw: &str, is_string: Option<&str>) -> Value {
    if is_string == Some("false")
        && let Ok(v) = serde_json::from_str::<Value>(raw)
    {
        return v;
    }
    Value::String(raw.to_string())
}

/// 一个从正文里认出来的工具调用：和流式收到的一样，args 是 JSON 字符串
#[derive(Clone, Debug, PartialEq)]
pub struct Leaked {
    pub id: String,
    pub name: String,
    pub args: String,
}

/// 一次正文清理结果：清理后的正文、可执行的完整调用、是否遇到被截断的调用
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SplitOutcome {
    pub clean: String,
    pub calls: Vec<Leaked>,
    pub truncated: bool,
}

/// 返回 (去掉标记后的正文, 工具调用)
pub fn split(text: &str) -> (String, Vec<Leaked>) {
    let out = split_detailed(text);
    (out.clean, out.calls)
}

/// 清理 DSML 标记并标记截断调用：参数完整的未闭合块仍按真实调用解析，参数不完整的块只清理不执行
pub fn split_detailed(text: &str) -> SplitOutcome {
    let Ok(Some(m)) = START.find(text) else {
        return no_start(text);
    };
    let start = m.start();
    let tags: Vec<_> = LAST.find_iter(&text[start..]).filter_map(|x| x.ok()).collect();
    let rest = match tags.last() {
        Some(t) if CLOSE.is_match(t.as_str()) => &text[start + t.end()..],
        _ => "",
    };
    let r = rest.trim();
    let clean = format!("{}{}", text[..start].trim_end(), if r.is_empty() { String::new() } else { format!("\n\n{r}") });
    let region = &text[start..];
    let mut calls = vec![];
    let mut truncated = false;
    let mut matched_any = false;
    for (k, c) in INVOKE.captures_iter(region).filter_map(|c| c.ok()).enumerate() {
        matched_any = true;
        let name = c.get(1).map(|x| x.as_str()).unwrap_or("").trim().to_string();
        let body = c.get(2).map(|x| x.as_str()).unwrap_or("");
        let after = c.get(0).map(|x| x.end()).unwrap_or(0);
        let closed = INVOKE_CLOSE_AT.is_match(&region[after..]).unwrap_or(false);
        let mut args = Map::new();
        let mut param_spans = vec![];
        for p in PARAM.captures_iter(body).filter_map(|p| p.ok()) {
            let key = p.get(1).map(|x| x.as_str()).unwrap_or("").to_string();
            let s = p.get(2).map(|x| x.as_str());
            let v = p.get(3).map(|x| x.as_str()).unwrap_or("");
            args.insert(key, value(v, s));
            if let Some(all) = p.get(0) {
                param_spans.push((all.start(), all.end()));
            }
        }
        let params_complete = params_cover_body(body, &param_spans);
        if !params_complete {
            // 参数标记被截断：不执行半截调用，只清理标记
            truncated = true;
            continue;
        }
        if !closed && !body.trim().is_empty() && param_spans.is_empty() && !invoke_body_complete_garbage(body) {
            truncated = true;
            continue;
        }
        if !closed && body.trim().is_empty() {
            // 只输出到 invoke 开标签就被截断，参数还没开始
            truncated = true;
            continue;
        }
        if !name.is_empty() {
            calls.push(Leaked { id: format!("call_dsml_{k}"), name, args: crate::py::dumps_u(&Value::Object(args)) });
        }
    }
    if !matched_any {
        truncated = true;
    }
    let clean = strip_trailing_partial(&clean, &mut truncated);
    SplitOutcome { clean: clean.trim().to_string(), calls, truncated }
}

/// 没有完整 DSML 开始标记时，检查末尾是否残留被截断的标记前缀
fn no_start(text: &str) -> SplitOutcome {
    let mut truncated = false;
    let clean = strip_trailing_partial(text, &mut truncated);
    SplitOutcome { clean: clean.to_string(), calls: vec![], truncated }
}

/// 正文内参数标记是否完整覆盖有效内容（只允许空白残留）
fn params_cover_body(body: &str, spans: &[(usize, usize)]) -> bool {
    if spans.is_empty() {
        return body.trim().is_empty();
    }
    let mut cur = 0usize;
    for &(s, e) in spans {
        if s < cur || e > body.len() || s > e {
            return false;
        }
        if !body[cur..s].trim().is_empty() {
            return false;
        }
        cur = e;
    }
    body[cur..].trim().is_empty()
}

/// 未闭合 invoke 的正文是完整 JSON 对象时也视为参数完整（兼容混合形状）
fn invoke_body_complete_garbage(body: &str) -> bool {
    serde_json::from_str::<Value>(body.trim()).is_ok_and(|v| v.is_object())
}

/// 清理尾部被截断的 DSML 标记前缀，并记录截断
fn strip_trailing_partial<'a>(text: &'a str, truncated: &mut bool) -> &'a str {
    let Some(i) = text.rfind('<') else { return text };
    let tail = &text[i..];
    let has_signal = tail.contains('｜') || tail.contains('|') || tail.starts_with("<D") || tail.starts_with("<DS");
    if has_signal && PARTIAL.is_match(tail) {
        *truncated = true;
        return text[..i].trim_end();
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaked_call() {
        let t = "好的\n<｜｜DSML｜｜ invoke name=\"message_bot\">\n<｜｜DSML｜｜ parameter name=\"to\" string=\"true\">Quark</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>";
        let (clean, calls) = split(t);
        assert_eq!(clean, "好的");
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "message_bot");
        assert_eq!(calls[0].args, r#"{"to": "Quark"}"#);
        assert_eq!(visible("你好<｜"), "你好".len());
        assert_eq!(visible("你好"), "你好".len());
    }

    #[test]
    fn unclosed_complete_invoke_is_executed_and_removed() {
        let t = "处理中\n<｜｜DSML｜｜ invoke name=\"save_page\">\n<｜｜DSML｜｜ parameter name=\"title\" string=\"true\">周报</｜｜DSML｜｜ parameter>";
        let out = split_detailed(t);
        assert_eq!(out.clean, "处理中");
        assert!(!out.truncated);
        assert_eq!(out.calls.len(), 1);
        assert_eq!(out.calls[0].name, "save_page");
        assert_eq!(out.calls[0].args, r#"{"title": "周报"}"#);
    }

    #[test]
    fn truncated_invoke_is_not_executed_and_does_not_leak_markers() {
        let t = "处理中\n<｜｜DSML｜｜ invoke name=\"save_page\">\n<｜｜DSML｜｜ parameter name=\"title\">周报";
        let out = split_detailed(t);
        assert_eq!(out.clean, "处理中");
        assert!(out.truncated);
        assert!(out.calls.is_empty());
        assert!(!out.clean.contains("DSML"));
    }

    #[test]
    fn partial_trailing_marker_is_removed() {
        let t = "已完成\n<｜";
        let out = split_detailed(t);
        assert_eq!(out.clean, "已完成");
        assert!(out.truncated);
    }
}
