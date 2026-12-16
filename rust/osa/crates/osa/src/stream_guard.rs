//! 模型回复的截断识别与续写辅助：DSML / 方言泄漏调用清理、finish_reason 判定。
//!
//! 流式响应被截断（finish_reason=length）或正文里的工具调用标记/参数不完整时，
//! 不能把半截内容当最终结果交给用户：调用方据此自动续写或重试。

use crate::dialect::Dialect;
use crate::dsml::{self, Leaked};
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// 单次回复最多自动续写次数
pub const MAX_CONTINUATIONS: usize = 2;

/// 自动续写仍被截断时展示给用户的提示
pub const TRUNCATED_NOTICE: &str = "\n\n（模型回复被截断，未能生成完整内容，请重试。）";

/// 从流式 chunk 读取 finish_reason（没有或为空返回 None）
pub fn finish_reason_of(chunk: &Value) -> Option<String> {
    chunk["choices"]
        .as_array()
        .and_then(|c| c.first())
        .and_then(|c| c["finish_reason"].as_str())
        .filter(|s| !s.is_empty())
        .map(String::from)
}

/// 清理后的正文、认出的泄漏调用、是否存在截断调用
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CleanReply {
    pub clean: String,
    pub leaked: Vec<Leaked>,
    pub truncated: bool,
}

/// 统一清理 DSML 与方言泄漏调用（未闭合完整调用仍返回执行，截断调用只清理不执行）
pub fn clean_reply(raw: &str, d: Option<Dialect>) -> CleanReply {
    let dsml_out = dsml::split_detailed(raw);
    let mut clean = dsml_out.clean;
    let mut leaked = dsml_out.calls;
    let mut truncated = dsml_out.truncated;
    if let Some(d) = d {
        let dialect_out = crate::dialect::split_detailed(&clean, d);
        clean = dialect_out.clean;
        leaked.extend(dialect_out.calls);
        truncated |= dialect_out.truncated;
    }
    CleanReply { clean: clean.trim().to_string(), leaked, truncated }
}

/// 工具参数是否为完整 JSON（空参数按 `{}` 处理）
pub fn args_complete(args: &str) -> bool {
    let t = args.trim();
    t.is_empty() || serde_json::from_str::<Value>(t).is_ok()
}

/// 是否拿到了可执行的完整原生调用
pub fn has_complete_calls(calls: &BTreeMap<i64, (String, String, String)>) -> bool {
    !calls.is_empty() && calls.values().all(|(_, _, args)| args_complete(args))
}

/// 是否必须续写/重试：已有可执行的完整调用时不续写；否则截断调用或 length 截断需续写
pub fn needs_continue(finish_reason: Option<&str>, truncated: bool, calls_ready: bool) -> bool {
    if calls_ready {
        return false;
    }
    truncated || finish_reason == Some("length")
}

/// 返回 full 中尚未推送给界面的后缀（按已推送前缀的最长公共字符边界切分，避免重复显示）
pub fn flush_suffix<'a>(full: &'a str, emitted: &str) -> &'a str {
    if let Some(rest) = full.strip_prefix(emitted) {
        return rest;
    }
    let mut k = 0usize;
    for (a, b) in full.chars().zip(emitted.chars()) {
        if a != b {
            break;
        }
        k += a.len_utf8();
    }
    &full[k..]
}

/// 把上一段被截断的回复与续写提示追加到本次请求消息副本
pub fn append_continuation(req_msgs: &mut Vec<Value>, partial: &str, truncated_call: bool, attempt: usize) {
    if !partial.trim().is_empty() {
        req_msgs.push(json!({"role": "assistant", "content": partial}));
    }
    let reason = if truncated_call {
        "上一条回复在工具调用标记或参数中途被截断。请从上一条中断的位置继续输出剩余内容，补全工具调用标记和参数；不要重复已经输出的部分。"
    } else {
        "上一条回复因长度限制被截断。请从上一条中断的位置继续输出剩余内容，不要重复已经输出的部分。"
    };
    req_msgs.push(json!({
        "role": "user",
        "content": format!("（系统：{reason}这是第 {attempt} 次自动续写。）")
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finish_reason_extracts_choice_field() {
        let chunk = json!({"choices": [{"delta": {}, "finish_reason": "length"}]});
        assert_eq!(finish_reason_of(&chunk).as_deref(), Some("length"));
        let chunk = json!({"choices": [{"delta": {}, "finish_reason": null}]});
        assert_eq!(finish_reason_of(&chunk), None);
        assert_eq!(finish_reason_of(&json!({"usage": {}})), None);
    }

    #[test]
    fn needs_continue_covers_length_and_truncated_calls() {
        assert!(!needs_continue(Some("stop"), false, false));
        assert!(needs_continue(Some("length"), false, false));
        assert!(!needs_continue(Some("length"), false, true));
        assert!(!needs_continue(Some("stop"), true, true));
        assert!(needs_continue(Some("stop"), true, false));
    }

    #[test]
    fn args_complete_checks_json() {
        assert!(args_complete(""));
        assert!(args_complete("{}"));
        assert!(args_complete(r#"{"title":"周报"}"#));
        assert!(!args_complete(r#"{"title":"周"#));
    }

    #[test]
    fn complete_calls_require_non_empty_and_valid_args() {
        let mut calls = BTreeMap::new();
        assert!(!has_complete_calls(&calls));
        calls.insert(0, ("id".into(), "save_page".into(), r#"{"title":"周报"}"#.into()));
        assert!(has_complete_calls(&calls));
        calls.insert(1, ("id2".into(), "save_page".into(), r#"{"title":"周"#.into()));
        assert!(!has_complete_calls(&calls));
    }

    #[test]
    fn clean_reply_handles_dsml_and_dialect() {
        let raw = "处理中\n<｜｜DSML｜｜ invoke name=\"save_page\">\n<｜｜DSML｜｜ parameter name=\"title\" string=\"true\">周报</｜｜DSML｜｜ parameter>";
        let out = clean_reply(raw, Some(Dialect::Deepseek));
        assert_eq!(out.clean, "处理中");
        assert!(!out.truncated);
        assert_eq!(out.leaked.len(), 1);
        assert_eq!(out.leaked[0].name, "save_page");

        let raw = "处理中\n<tool_call>save_page\n<arg_key>title</arg_key><arg_value>\"周";
        let out = clean_reply(raw, Some(Dialect::Glm));
        assert_eq!(out.clean, "处理中");
        assert!(out.truncated);
        assert!(out.leaked.is_empty());
        assert!(!out.clean.contains("<tool_call>"));
    }

    #[test]
    fn flush_suffix_returns_only_unemitted_tail() {
        assert_eq!(flush_suffix("你好世界", "你好"), "世界");
        assert_eq!(flush_suffix("你好世界", "你好世界"), "");
        assert_eq!(flush_suffix("你好世界", "你"), "好世界");
        assert_eq!(flush_suffix("新的内容", "旧的"), "新的内容");
    }

    #[test]
    fn append_continuation_keeps_partial_and_adds_prompt() {
        let mut msgs = vec![json!({"role": "user", "content": "原问题"})];
        append_continuation(&mut msgs, "半截正文", false, 1);
        assert_eq!(msgs.len(), 3);
        assert_eq!(msgs[1]["role"], "assistant");
        assert_eq!(msgs[1]["content"], "半截正文");
        assert_eq!(msgs[2]["role"], "user");
        assert!(msgs[2]["content"].as_str().unwrap().contains("第 1 次自动续写"));
    }
}
