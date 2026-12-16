//! 工具调用方言（移植自 IDE src/main/utils/aiRuntime/core/dialect 的方言表）
//!
//! 各家模型家族对「工具调用 / 工具结果」的文本形状约定不同，这里做两件事：
//!
//! 1. 历史改写（[`flatten_tool_history`]）：部分模型家族不回看原生 tool 消息历史
//!    （实测 glm 系会反复重发同一个调用），把历史里的 tool_calls / tool 消息按
//!    方言形状改写成文本；工具定义（tools）保留，模型照常走 function calling。
//! 2. 正文兜底解析（[`split`]）：改写后模型有时模仿文本形状把调用写进正文而不走
//!    function calling，认出来当真的调用执行，标记本身不给用户看。
//!
//! 方言与 IDE 一一对应：yuan(默认)/anthropic/qwen/hermes/deepseek/glm/kimi/llama/
//! phi/mistral/gemma/cohere/aly/minimax/harmony/gemini。

use crate::dsml::{Leaked, SplitOutcome};
use crate::py;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// 方言标识
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dialect {
    /// 本仓默认协议（`<tool_call name="…">参数 JSON</tool_call>`）
    Yuan,
    Anthropic,
    Qwen,
    Hermes,
    Deepseek,
    Glm,
    Kimi,
    Mistral,
    Llama,
    Phi,
    Gemma,
    Cohere,
    Aly,
    Minimax,
    Harmony,
    Gemini,
}

/// 调用块形状
#[derive(Clone, Copy, PartialEq, Eq)]
enum Shape {
    /// `<tool_call name="X">JSON</tool_call>`
    AttributeXml,
    /// `<invoke name="X"><parameter name="k">v</parameter></invoke>`
    AnthropicXml,
    /// `<tool_call>{"name":…,"arguments":…}</tool_call>`
    JsonTag,
    /// `<｜tool▁call▁begin｜>名字<｜tool▁sep｜>JSON<｜tool▁call▁end｜>`
    DeepseekToken,
    /// `<tool_call>名字<arg_key>k</arg_key><arg_value>v</arg_value></tool_call>`
    GlmKeyValue,
    /// `<|tool_call_begin|>functions.名字:0<|tool_call_argument_begin|>JSON<|tool_call_end|>`
    KimiToken,
    /// `<|start|>assistant<|channel|>commentary to=functions.名字<|message|>JSON<|call|>`
    HarmonyChannel,
    /// ```tool_code 围栏里的 Python 调用
    GeminiCode,
}

struct Profile {
    call_open: &'static str,
    call_close: &'static str,
    shape: Shape,
    /// deepseek/kimi：名字与 JSON 参数之间的分隔标记
    arg_sep: &'static str,
    /// glm：键值对四件套
    arg_key: (&'static str, &'static str),
    arg_value: (&'static str, &'static str),
    /// 一轮多个调用外面的区段包装
    wrapper: Option<(&'static str, &'static str)>,
}

// deepseek 私有令牌（全角竖线 U+FF5C，下划线 U+2581）
const DS_CALL_BEGIN: &str = "<\u{FF5C}tool\u{2581}call\u{2581}begin\u{FF5C}>";
const DS_CALL_END: &str = "<\u{FF5C}tool\u{2581}call\u{2581}end\u{FF5C}>";
const DS_SEP: &str = "<\u{FF5C}tool\u{2581}sep\u{FF5C}>";
const DS_CALLS_BEGIN: &str = "<\u{FF5C}tool\u{2581}calls\u{2581}begin\u{FF5C}>";
const DS_CALLS_END: &str = "<\u{FF5C}tool\u{2581}calls\u{2581}end\u{FF5C}>";
const DS_OUT_BEGIN: &str = "<\u{FF5C}tool\u{2581}output\u{2581}begin\u{FF5C}>";
const DS_OUT_END: &str = "<\u{FF5C}tool\u{2581}output\u{2581}end\u{FF5C}>";

const NONE: (&str, &str) = ("", "");

/// 取方言配置
fn profile(d: Dialect) -> Profile {
    match d {
        Dialect::Yuan => Profile {
            call_open: "<tool_call name=\"",
            call_close: "</tool_call>",
            shape: Shape::AttributeXml,
            arg_sep: "",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: None,
        },
        Dialect::Anthropic => Profile {
            call_open: "<invoke name=\"",
            call_close: "</invoke>",
            shape: Shape::AnthropicXml,
            arg_sep: "",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: None,
        },
        Dialect::Qwen | Dialect::Hermes | Dialect::Llama | Dialect::Phi => Profile {
            call_open: "<tool_call>",
            call_close: "</tool_call>",
            shape: Shape::JsonTag,
            arg_sep: "",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: None,
        },
        Dialect::Deepseek => Profile {
            call_open: DS_CALL_BEGIN,
            call_close: DS_CALL_END,
            shape: Shape::DeepseekToken,
            arg_sep: DS_SEP,
            arg_key: NONE,
            arg_value: NONE,
            wrapper: Some((DS_CALLS_BEGIN, DS_CALLS_END)),
        },
        Dialect::Glm => Profile {
            call_open: "<tool_call>",
            call_close: "</tool_call>",
            shape: Shape::GlmKeyValue,
            arg_sep: "",
            arg_key: ("<arg_key>", "</arg_key>"),
            arg_value: ("<arg_value>", "</arg_value>"),
            wrapper: None,
        },
        Dialect::Kimi => Profile {
            call_open: "<|tool_call_begin|>",
            call_close: "<|tool_call_end|>",
            shape: Shape::KimiToken,
            arg_sep: "<|tool_call_argument_begin|>",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: Some(("<|tool_calls_section_begin|>", "<|tool_calls_section_end|>")),
        },
        // mistral/gemma/cohere/aly：原生形状异构，回落默认协议形状（与 IDE 一致）
        Dialect::Mistral | Dialect::Gemma | Dialect::Cohere | Dialect::Aly => Profile {
            call_open: "<tool_call name=\"",
            call_close: "</tool_call>",
            shape: Shape::AttributeXml,
            arg_sep: "",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: None,
        },
        Dialect::Minimax => Profile {
            call_open: "<invoke name=\"",
            call_close: "</invoke>",
            shape: Shape::AnthropicXml,
            arg_sep: "",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: Some(("<minimax:tool_call>", "</minimax:tool_call>")),
        },
        Dialect::Harmony => Profile {
            call_open: "<|start|>assistant<|channel|>commentary to=functions.",
            call_close: "<|call|>",
            shape: Shape::HarmonyChannel,
            arg_sep: "",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: None,
        },
        Dialect::Gemini => Profile {
            call_open: "```tool_code",
            call_close: "```",
            shape: Shape::GeminiCode,
            arg_sep: "",
            arg_key: NONE,
            arg_value: NONE,
            wrapper: None,
        },
    }
}

/// 按模型名探测方言（与 IDE resolveDialectIdForModel 同序；认不出就是 None = 原生消息照常）
pub fn resolve(model: &str) -> Option<Dialect> {
    let p = model.to_lowercase();
    if p.contains("anthropic") || p.contains("claude") {
        return Some(Dialect::Anthropic);
    }
    if p.contains("qwen") {
        return Some(Dialect::Qwen);
    }
    if p.contains("hermes") || p.contains("nous") {
        return Some(Dialect::Hermes);
    }
    if p.contains("deepseek") {
        return Some(Dialect::Deepseek);
    }
    if p.contains("glm") || p.contains("zhipu") {
        return Some(Dialect::Glm);
    }
    if p.contains("kimi") || p.contains("moonshot") {
        return Some(Dialect::Kimi);
    }
    if p.contains("minimax") {
        return Some(Dialect::Minimax);
    }
    if p.contains("harmony") || p.contains("gpt-oss") || p.contains("gpt_oss") {
        return Some(Dialect::Harmony);
    }
    if p.contains("mistral") || p.contains("mixtral") || p.contains("pixtral") {
        return Some(Dialect::Mistral);
    }
    if p.contains("llama") {
        return Some(Dialect::Llama);
    }
    if p.contains("phi-") || p.contains("phi3") || p.contains("phi4") {
        return Some(Dialect::Phi);
    }
    if p.contains("gemini") {
        return Some(Dialect::Gemini);
    }
    if p.contains("gemma") {
        return Some(Dialect::Gemma);
    }
    if p.contains("cohere") || p.contains("command-r") || p.contains("command-a") {
        return Some(Dialect::Cohere);
    }
    if p.split(|c: char| !c.is_ascii_alphanumeric()).any(|w| w == "aly") {
        return Some(Dialect::Aly);
    }
    None
}

/// 系统提示里的一段说明：让模型别模仿改写后的文本调用
pub fn hint(d: Dialect) -> &'static str {
    match d {
        Dialect::Gemini => "工具调用必须通过 function calling 机制发起（消息里的 tool_calls 字段）。历史消息里的 ```tool_code / ```tool_outputs 围栏是系统改写的调用记录，你只管读取里面的结果；自己发起调用时不要模仿这些文本格式，也不要把调用写进回复正文。",
        _ => "工具调用必须通过 function calling 机制发起（消息里的 tool_calls 字段）。历史消息里的工具调用与结果被系统改写成了文本记录（形如 [已调用工具 …]、[工具 … 的执行结果] 或各方言标记块），你只管读取里面的结果；自己发起调用时不要模仿这些文本格式，也不要把调用写进回复正文。",
    }
}

// ---------- 历史改写 ----------

/// 把历史里的 tool_calls / tool 消息改写成方言文本（幂等：改写后不再有这些字段）。
/// 工具定义（tools）保留在请求里，模型照常走 function calling 输出调用。
pub fn flatten_tool_history(msgs: &mut [Value], d: Dialect) {
    let mut names: HashMap<String, String> = HashMap::new();
    for m in msgs.iter() {
        if m["role"] == "assistant"
            && let Some(calls) = m["tool_calls"].as_array()
        {
            for c in calls {
                let id = c["id"].as_str().unwrap_or("").to_string();
                if !id.is_empty() {
                    names.insert(id, c["function"]["name"].as_str().unwrap_or("").to_string());
                }
            }
        }
    }
    for m in msgs.iter_mut() {
        let role = m["role"].as_str().unwrap_or("").to_string();
        if role == "assistant" {
            let Some(calls) = m["tool_calls"].as_array().cloned() else { continue };
            let mut text = m["content"].as_str().unwrap_or("").to_string();
            let rendered = render_calls(&calls, d);
            if !rendered.is_empty() {
                if !text.is_empty() {
                    text.push('\n');
                }
                text.push_str(&rendered);
            }
            m["content"] = json!(text);
            if let Some(o) = m.as_object_mut() {
                o.remove("tool_calls");
                o.remove("reasoning_content");
            }
        } else if role == "tool" {
            let id = m["tool_call_id"].as_str().unwrap_or("").to_string();
            let name = names.get(&id).cloned().unwrap_or_default();
            let body = m["content"].as_str().unwrap_or("").to_string();
            *m = json!({"role": "user", "content": render_result(&name, &body, d)});
        }
    }
}

/// 一轮里的多个调用（按方言形状编码，区段包装只包一次）
fn render_calls(calls: &[Value], d: Dialect) -> String {
    let p = profile(d);
    let parts: Vec<String> = calls
        .iter()
        .map(|c| {
            let name = c["function"]["name"].as_str().unwrap_or("");
            let args = c["function"]["arguments"].as_str().unwrap_or("{}");
            encode_call(name, args, d)
        })
        .collect();
    if parts.is_empty() {
        return String::new();
    }
    let joined = if p.wrapper.is_some() { parts.concat() } else { parts.join("\n") };
    match p.wrapper {
        Some((a, b)) => format!("{a}{joined}{b}"),
        None => joined,
    }
}

/// 编码一次调用
fn encode_call(name: &str, args: &str, d: Dialect) -> String {
    let p = profile(d);
    let jname = Value::String(name.to_string()).to_string();
    match p.shape {
        Shape::JsonTag => {
            // JSON 字符串里 `\/` 与 `/` 等价：转义后仍可被 JSON.parse 还原
            let escaped = args.replace(p.call_close, &p.call_close.replacen('/', "\\/", 1));
            format!("{}{{\"name\":{jname},\"arguments\":{escaped}}}\n{}", p.call_open, p.call_close)
        }
        Shape::DeepseekToken => format!("{}{}{}{}{}", p.call_open, name, p.arg_sep, args, p.call_close),
        Shape::KimiToken => {
            format!("{}functions.{}:0{}{}{}", p.call_open, name, p.arg_sep, args, p.call_close)
        }
        Shape::GlmKeyValue => {
            format!("{}{}\n{}{}", p.call_open, name, encode_glm_pairs(args, &p), p.call_close)
        }
        Shape::HarmonyChannel => {
            // JSON 字符串内 `\u003c` 可还原为 `<`
            let escaped = args.replace(p.call_close, &format!("\\u003c{}", &p.call_close[1..]));
            format!("{}{}<|message|>{}{}", p.call_open, name, escaped, p.call_close)
        }
        Shape::GeminiCode => format!("{}\n{}\n{}", p.call_open, render_python_call(name, args), p.call_close),
        Shape::AttributeXml | Shape::AnthropicXml => {
            if d == Dialect::Minimax {
                // minimax 用 <parameter> 子元素承载参数（与教学文本一致）
                return format!("{}{name}\">{}{}", p.call_open, encode_minimax_params(args), p.call_close);
            }
            let escaped = args.replace(p.call_close, &format!("&lt;{}", &p.call_close[1..]));
            format!("{}{}\">\n{}\n{}", p.call_open, name, escaped, p.call_close)
        }
    }
}

/// GLM：`<arg_key>k</arg_key><arg_value>JSON</arg_value>` 四件套
fn encode_glm_pairs(raw_args: &str, p: &Profile) -> String {
    let Ok(Value::Object(o)) = serde_json::from_str::<Value>(raw_args) else {
        return raw_args.to_string();
    };
    o.iter()
        .map(|(k, v)| {
            format!("{}{}{}{}{}{}", p.arg_key.0, k, p.arg_key.1, p.arg_value.0, py::dumps_u(v), p.arg_value.1)
        })
        .collect()
}

/// minimax：`<parameter name="k">v</parameter>`
fn encode_minimax_params(raw_args: &str) -> String {
    let Ok(Value::Object(o)) = serde_json::from_str::<Value>(raw_args) else {
        return format!("<parameter name=\"value\">{}</parameter>", escape_param(raw_args));
    };
    o.iter()
        .map(|(k, v)| {
            let text = match v {
                Value::String(s) => s.clone(),
                other => py::dumps_u(other),
            };
            format!("<parameter name=\"{}\">{}</parameter>", k.replace('"', "&quot;"), escape_param(&text))
        })
        .collect()
}

/// 参数正文里的结束标签转义（解码侧会还原）
fn escape_param(text: &str) -> String {
    text.replace("</parameter>", "&lt;/parameter&gt;")
}

/// 编码一次工具结果（tool 消息 → 文本）
fn render_result(name: &str, body: &str, d: Dialect) -> String {
    match d {
        Dialect::Deepseek => format!("{DS_OUT_BEGIN}{body}{DS_OUT_END}"),
        Dialect::Kimi => format!("## Return of functions.{name}:0\n{body}"),
        Dialect::Minimax => format!(
            "<function_results>\n<result>\n<tool_name>{name}</tool_name>\n<stdout>{body}</stdout>\n</result>\n</function_results>"
        ),
        Dialect::Harmony => {
            format!("<|start|>functions.{name} to=assistant<|channel|>commentary<|message|>{body}<|end|>")
        }
        Dialect::Gemini => {
            // 正文里的围栏序列用零宽字符打断，避免提前闭合
            let safe = body.replace("```", "`\u{200b}``");
            format!("```tool_outputs\n{safe}\n```")
        }
        Dialect::Glm => format!("<observation>\n<tool_response>\n{body}\n</tool_response>\n</observation>"),
        _ => format!("<tool_response>\n{body}\n</tool_response>"),
    }
}

// ---------- 正文兜底解析 ----------

/// 从正文认出方言形状的工具调用：返回清理后的正文、调用列表和是否被截断
pub fn split_detailed(text: &str, d: Dialect) -> SplitOutcome {
    let p = profile(d);
    let mut ranges: Vec<(usize, usize)> = vec![];
    let mut leaks: Vec<Leaked> = vec![];
    let mut truncated = false;
    match p.shape {
        Shape::AttributeXml => scan_tag(text, p.call_open, p.call_close, &mut ranges, &mut leaks, false, &mut truncated),
        Shape::AnthropicXml => scan_tag(text, p.call_open, p.call_close, &mut ranges, &mut leaks, true, &mut truncated),
        Shape::JsonTag => scan_json_tag(text, &mut ranges, &mut leaks, &mut truncated),
        Shape::DeepseekToken => scan_token(text, &p, false, &mut ranges, &mut leaks, &mut truncated),
        Shape::KimiToken => scan_token(text, &p, true, &mut ranges, &mut leaks, &mut truncated),
        Shape::GlmKeyValue => scan_glm(text, &p, &mut ranges, &mut leaks, &mut truncated),
        Shape::HarmonyChannel => scan_harmony(text, &p, &mut ranges, &mut leaks, &mut truncated),
        Shape::GeminiCode => scan_gemini(text, &mut ranges, &mut leaks, &mut truncated),
    }
    // 兜底：模型有时不按自己的方言形状写，改用别的通用形状写调用。
    // 主形状一无所获时，按其余通用形状再认一遍，别让调用块被当正文删掉、动作却丢了。
    if leaks.is_empty() {
        if p.shape != Shape::AttributeXml {
            scan_tag(text, "<tool_call name=\"", "</tool_call>", &mut ranges, &mut leaks, false, &mut truncated);
        }
        if leaks.is_empty() && p.shape != Shape::JsonTag {
            scan_json_tag(text, &mut ranges, &mut leaks, &mut truncated);
        }
        if leaks.is_empty() && p.shape != Shape::AnthropicXml {
            scan_tag(text, "<invoke name=\"", "</invoke>", &mut ranges, &mut leaks, true, &mut truncated);
        }
    }
    // 旧版本历史改写遗留的方括号格式，总是识别
    scan_bracket(text, &mut ranges, &mut leaks, &mut truncated);
    // 包装等非可见标记
    for tok in junk_tokens(d) {
        mark_token(text, tok, &mut ranges);
    }
    let mut clean = remove_ranges(text, ranges);
    let markers = partial_markers(d, &p);
    let trimmed = strip_trailing_partial(&clean, &markers, &mut truncated);
    if trimmed.len() != clean.len() {
        clean = trimmed.to_string();
    }
    SplitOutcome { clean: clean.trim().to_string(), calls: leaks, truncated }
}

/// 从正文认出方言形状的工具调用，返回（去掉调用块后的正文，调用列表）
pub fn split(text: &str, d: Dialect) -> (String, Vec<Leaked>) {
    let out = split_detailed(text, d);
    (out.clean, out.calls)
}

/// 当前方言可能出现在尾部、需要压住的标记前缀集合
fn partial_markers<'a>(d: Dialect, p: &'a Profile) -> Vec<&'a str> {
    let mut markers: Vec<&'a str> = vec![
        p.call_open,
        p.call_close,
        "<tool_call",
        "<tool_call name=\"",
        "</tool_call>",
        "<invoke",
        "<invoke name=\"",
        "</invoke>",
        "<parameter",
        "</parameter>",
        "```tool_code",
        "```thinking",
        "```tool_outputs",
        "```",
        "[已调用工具",
    ];
    if let Some((a, b)) = p.wrapper {
        markers.push(a);
        markers.push(b);
    }
    if !p.arg_sep.is_empty() {
        markers.push(p.arg_sep);
    }
    if !p.arg_key.0.is_empty() {
        markers.push(p.arg_key.0);
        markers.push(p.arg_key.1);
        markers.push(p.arg_value.0);
        markers.push(p.arg_value.1);
    }
    if d == Dialect::Deepseek {
        markers.extend([DS_CALLS_BEGIN, DS_CALLS_END]);
    }
    markers
}

/// 去掉尾部残留的标记前缀并标记截断
fn strip_trailing_partial<'a>(text: &'a str, markers: &[&str], truncated: &mut bool) -> &'a str {
    let bytes = text.as_bytes();
    let mut cut = text.len();
    for marker in markers {
        if marker.is_empty() {
            continue;
        }
        let mb = marker.as_bytes();
        let max = mb.len().saturating_sub(1).min(bytes.len());
        for len in (1..=max).rev() {
            let start = bytes.len() - len;
            if !text.is_char_boundary(start) {
                continue;
            }
            if mb.starts_with(&bytes[start..]) {
                if len >= 2 && start < cut {
                    cut = start;
                }
                break;
            }
        }
    }
    if cut < text.len() {
        *truncated = true;
        return &text[..cut];
    }
    text
}

/// 参数是否已经是完整 JSON
fn complete_json(raw: &str) -> bool {
    let t = raw.trim();
    !t.is_empty() && serde_json::from_str::<Value>(t).is_ok()
}

/// anthropic 参数块里的每个 parameter 是否都闭合完整
fn parameters_complete(body: &str) -> bool {
    let mut j = 0;
    let mut seen = false;
    while let Some(rel) = body[j..].find("<parameter") {
        let at = j + rel;
        let Some(gt) = body[at..].find('>') else { return false };
        let after = at + gt + 1;
        let Some(rel_close) = body[after..].find("</parameter>") else { return false };
        let text = body[after..after + rel_close].trim();
        if text.is_empty() && !body[at..after].contains("name=") {
            return false;
        }
        seen = true;
        j = after + rel_close + "</parameter>".len();
    }
    if j < body.len() && !body[j..].trim().is_empty() {
        return false;
    }
    seen
}

/// glm 键值对是否完整覆盖参数正文
fn glm_pairs_complete(pairs: &str) -> bool {
    let mut j = 0;
    let mut seen = false;
    while let Some(rel) = pairs[j..].find("<arg_key>") {
        let at = j + rel;
        let Some(krel) = pairs[at..].find("</arg_key>") else { return false };
        let key = pairs[at + "<arg_key>".len()..at + krel].trim();
        if key.is_empty() {
            return false;
        }
        let v_at = at + krel + "</arg_key>".len();
        let Some(vrel) = pairs[v_at..].find("<arg_value>") else { return false };
        let v_start = v_at + vrel + "<arg_value>".len();
        let Some(vc) = pairs[v_start..].find("</arg_value>") else { return false };
        seen = true;
        j = v_start + vc + "</arg_value>".len();
    }
    if j < pairs.len() && !pairs[j..].trim().is_empty() {
        return false;
    }
    seen
}

/// 包装类标记（不可见，直接删掉）
fn junk_tokens(d: Dialect) -> &'static [&'static str] {
    match d {
        Dialect::Deepseek => &[DS_CALLS_BEGIN, DS_CALLS_END],
        Dialect::Kimi => &["<|tool_calls_section_begin|>", "<|tool_calls_section_end|>"],
        Dialect::Minimax => &["<minimax:tool_call>", "</minimax:tool_call>"],
        _ => &[],
    }
}

fn mark_token(text: &str, tok: &str, ranges: &mut Vec<(usize, usize)>) {
    if tok.is_empty() {
        return;
    }
    let mut i = 0;
    while let Some(rel) = text[i..].find(tok) {
        let s = i + rel;
        ranges.push((s, s + tok.len()));
        i = s + tok.len();
    }
}

/// `<tool_call name="X">JSON</tool_call>` / `<invoke name="X"><parameter…></invoke>`
fn scan_tag(
    text: &str,
    open: &str,
    close: &str,
    ranges: &mut Vec<(usize, usize)>,
    leaks: &mut Vec<Leaked>,
    params: bool,
    truncated: &mut bool,
) {
    let mut i = 0;
    while let Some(rel) = text[i..].find(open) {
        let start = i + rel;
        let name_at = start + open.len();
        // 开标签头被截断：整段到结尾都不能给用户看
        let Some(qrel) = text[name_at..].find("\">") else {
            ranges.push((start, text.len()));
            *truncated = true;
            break;
        };
        let name = text[name_at..name_at + qrel].trim().to_string();
        let body_at = name_at + qrel + 2;
        // 缺少结束标签：按未闭合块处理，完整参数仍执行，半截参数不执行并标记截断
        let (body, end, closed) = match text[body_at..].find(close) {
            Some(crel) => (&text[body_at..body_at + crel], body_at + crel + close.len(), true),
            None => (&text[body_at..], text.len(), false),
        };
        ranges.push((start, end));
        let args = if params { parse_parameters(body) } else { normalize_args(body) };
        let complete = if params {
            parameters_complete(body) || complete_json(body)
        } else {
            complete_json(body) || body.trim().is_empty()
        };
        if !closed && !complete {
            *truncated = true;
            i = end;
            continue;
        }
        if !name.is_empty() {
            leaks.push(Leaked { id: format!("call_text_{}", leaks.len()), name, args });
        }
        i = end;
    }
}

/// `<tool_call>{"name":…,"arguments":…}</tool_call>`（qwen/hermes/llama/phi）
fn scan_json_tag(text: &str, ranges: &mut Vec<(usize, usize)>, leaks: &mut Vec<Leaked>, truncated: &mut bool) {
    let (open, close) = ("<tool_call>", "</tool_call>");
    let mut i = 0;
    while let Some(rel) = text[i..].find(open) {
        let start = i + rel;
        let body_at = start + open.len();
        let (body, end, closed) = match text[body_at..].find(close) {
            Some(crel) => (&text[body_at..body_at + crel], body_at + crel + close.len(), true),
            None => (&text[body_at..], text.len(), false),
        };
        let body = body.trim();
        ranges.push((start, end));
        match serde_json::from_str::<Value>(body) {
            Ok(v) if v["name"].as_str().is_some_and(|s| !s.is_empty()) => {
                let name = v["name"].as_str().unwrap_or("").to_string();
                let args = &v["arguments"];
                leaks.push(Leaked {
                    id: format!("call_text_{}", leaks.len()),
                    name,
                    args: if args.is_null() { "{}".into() } else { py::dumps_u(args) },
                });
            }
            _ if !closed => *truncated = true,
            _ => {}
        }
        i = end;
    }
}

/// deepseek / kimi：名字在调用体内，靠分隔标记切开
fn scan_token(
    text: &str,
    p: &Profile,
    prefix_functions: bool,
    ranges: &mut Vec<(usize, usize)>,
    leaks: &mut Vec<Leaked>,
    truncated: &mut bool,
) {
    let mut i = 0;
    while let Some(rel) = text[i..].find(p.call_open) {
        let start = i + rel;
        let body_at = start + p.call_open.len();
        let (body, end, closed) = match text[body_at..].find(p.call_close) {
            Some(crel) => (&text[body_at..body_at + crel], body_at + crel + p.call_close.len(), true),
            None => (&text[body_at..], text.len(), false),
        };
        ranges.push((start, end));
        let Some(sep) = body.find(p.arg_sep) else {
            if !closed {
                *truncated = true;
            }
            i = end;
            continue;
        };
        let mut name = body[..sep].trim().to_string();
        if prefix_functions {
            name = name.strip_prefix("functions.").unwrap_or(&name).to_string();
            if let Some(colon) = name.find(':') {
                name.truncate(colon);
            }
        }
        let raw_args = &body[sep + p.arg_sep.len()..];
        if !closed && !complete_json(raw_args) {
            *truncated = true;
            i = end;
            continue;
        }
        let args = normalize_args(raw_args);
        if !name.is_empty() {
            leaks.push(Leaked { id: format!("call_text_{}", leaks.len()), name, args });
        }
        i = end;
    }
}

/// glm：`<tool_call>名字\n<arg_key>k</arg_key><arg_value>v</arg_value>…</tool_call>`
fn scan_glm(
    text: &str,
    p: &Profile,
    ranges: &mut Vec<(usize, usize)>,
    leaks: &mut Vec<Leaked>,
    truncated: &mut bool,
) {
    let mut i = 0;
    while let Some(rel) = text[i..].find(p.call_open) {
        let start = i + rel;
        let body_at = start + p.call_open.len();
        let (body, end, closed) = match text[body_at..].find(p.call_close) {
            Some(crel) => (&text[body_at..body_at + crel], body_at + crel + p.call_close.len(), true),
            None => (&text[body_at..], text.len(), false),
        };
        ranges.push((start, end));
        // 名字到首个键标记、换行、JSON 对象或空白为止（有的模型写成 `名字{"参数":…}`）
        let name_end = body
            .find(|c: char| c == '\n' || c == '<' || c == '{' || c == '[' || c.is_whitespace())
            .unwrap_or(body.len());
        let name = body[..name_end].trim().to_string();
        let pairs = &body[name_end..];
        // 未闭合且名字后面的参数块不完整：不执行半截调用，只清理标记
        if !closed {
            let rest = pairs.trim();
            let complete = glm_pairs_complete(pairs)
                || (rest.starts_with('{') && complete_json(rest))
                || (rest.is_empty() && !name.is_empty());
            if !complete || name.is_empty() {
                *truncated = true;
                i = end;
                continue;
            }
        }
        let mut args = Map::new();
        let mut j = 0;
        while let Some(krel) = pairs[j..].find(p.arg_key.0) {
            let k_at = j + krel + p.arg_key.0.len();
            let Some(kc) = pairs[k_at..].find(p.arg_key.1) else { break };
            let key = pairs[k_at..k_at + kc].trim().to_string();
            let v_at = k_at + kc + p.arg_key.1.len();
            let Some(vrel) = pairs[v_at..].find(p.arg_value.0).map(|x| v_at + x) else { break };
            let v_text_at = vrel + p.arg_value.0.len();
            let Some(vc) = pairs[v_text_at..].find(p.arg_value.1) else { break };
            let raw = pairs[v_text_at..v_text_at + vc].trim();
            args.insert(key, json_or_str(raw));
            j = v_text_at + vc + p.arg_value.1.len();
        }
        if !name.is_empty() {
            // 没有键值对时参数可能是 JSON（模型混用了别的形状）；再不行就按空参数交给执行层报错引导
            let args_json = if args.is_empty() {
                let rest = pairs.trim();
                match rest.starts_with('{') {
                    true => serde_json::from_str::<Value>(rest).ok().filter(|v| v.is_object()),
                    false => None,
                }
                .map(|v| py::dumps_u(&v))
                .unwrap_or_else(|| "{}".into())
            } else {
                py::dumps_u(&Value::Object(args))
            };
            leaks.push(Leaked { id: format!("call_text_{}", leaks.len()), name, args: args_json });
        }
        i = end;
    }
}

/// harmony：`<|start|>assistant<|channel|>commentary to=functions.名字<|message|>JSON<|call|>`
fn scan_harmony(
    text: &str,
    p: &Profile,
    ranges: &mut Vec<(usize, usize)>,
    leaks: &mut Vec<Leaked>,
    truncated: &mut bool,
) {
    let mut i = 0;
    while let Some(rel) = text[i..].find(p.call_open) {
        let start = i + rel;
        let name_at = start + p.call_open.len();
        let Some(mrel) = text[name_at..].find("<|message|>") else {
            // 调用头被截断：整段到结尾都不能给用户看
            ranges.push((start, text.len()));
            *truncated = true;
            break;
        };
        let raw_name = text[name_at..name_at + mrel].trim();
        let name = raw_name.split("<|constrain|>").next().unwrap_or(raw_name).trim().to_string();
        let body_at = name_at + mrel + "<|message|>".len();
        let (body, end, closed) = match text[body_at..].find(p.call_close) {
            Some(crel) => (&text[body_at..body_at + crel], body_at + crel + p.call_close.len(), true),
            None => (&text[body_at..], text.len(), false),
        };
        ranges.push((start, end));
        let body = body.replace("<|constrain|>json", "");
        if !closed && !complete_json(&body) {
            *truncated = true;
            i = end;
            continue;
        }
        if !name.is_empty() {
            leaks.push(Leaked {
                id: format!("call_text_{}", leaks.len()),
                name,
                args: normalize_args(&body),
            });
        }
        i = end;
    }
}

/// gemini：```tool_code 围栏里的 `default_api.名字(k=v, …)`
fn scan_gemini(text: &str, ranges: &mut Vec<(usize, usize)>, leaks: &mut Vec<Leaked>, truncated: &mut bool) {
    let mut i = 0;
    while let Some(rel) = text[i..].find("```tool_code") {
        let start = i + rel;
        let body_at = start + "```tool_code".len();
        let (body, end, closed) = match text[body_at..].find("```") {
            Some(crel) => (&text[body_at..body_at + crel], body_at + crel + 3, true),
            None => (&text[body_at..], text.len(), false),
        };
        ranges.push((start, end));
        let block_truncated = !closed;
        let mut found = false;
        let mut j = 0;
        while let Some(prel) = body[j..].find("default_api.") {
            let n_at = j + prel + "default_api.".len();
            let n_end = body[n_at..]
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '.'))
                .map(|x| n_at + x)
                .unwrap_or(body.len());
            let name = body[n_at..n_end].trim().to_string();
            let Some(paren) = body[n_end..].find('(').map(|x| n_end + x) else {
                *truncated = true;
                break;
            };
            let Some(close) = matching(body, paren) else {
                *truncated = true;
                break;
            };
            found = true;
            if !name.is_empty() {
                let args = py_args(&body[paren + 1..close]);
                leaks.push(Leaked { id: format!("call_text_{}", leaks.len()), name, args: py::dumps_u(&args) });
            }
            j = close + 1;
        }
        if block_truncated && !found {
            *truncated = true;
        }
        i = end;
    }
    // thinking / tool_outputs 围栏也不是可见正文
    for tok in ["```thinking", "```tool_outputs"] {
        let mut i = 0;
        while let Some(rel) = text[i..].find(tok) {
            let start = i + rel;
            let body_at = start + tok.len();
            let (end, closed) = match text[body_at..].find("```") {
                Some(crel) => (body_at + crel + 3, true),
                None => (text.len(), false),
            };
            ranges.push((start, end));
            if !closed {
                *truncated = true;
            }
            i = end;
        }
    }
}

/// 旧版本历史改写遗留：`[已调用工具 名字，参数 {…}]`
fn scan_bracket(text: &str, ranges: &mut Vec<(usize, usize)>, leaks: &mut Vec<Leaked>, truncated: &mut bool) {
    let open = "[已调用工具";
    let mut i = 0;
    while let Some(rel) = text[i..].find(open) {
        let start = i + rel;
        let rest_at = start + open.len();
        let name_len = text[rest_at..]
            .find(|c: char| c.is_whitespace() || c == '，' || c == ',' || c == ']')
            .unwrap_or(text.len() - rest_at);
        let name = text[rest_at..rest_at + name_len].trim().to_string();
        let mut j = rest_at + name_len;
        let bracket = text[j..].find(']').map(|x| j + x);
        let mut args = "{}".to_string();
        if let Some(prel) = text[j..].find("参数").map(|x| j + x)
            && bracket.is_none_or(|bc| prel < bc)
            && let Some(bopen) = text[prel..].find('{').map(|x| prel + x)
            && let Some(bclose) = matching(text, bopen)
        {
            args = normalize_args(&text[bopen..=bclose]);
            j = bclose + 1;
        }
        let (end, closed) = match text[j..].find(']') {
            Some(x) => (j + x + 1, true),
            None => (text.len(), false),
        };
        ranges.push((start, end));
        if !closed {
            *truncated = true;
            i = end;
            continue;
        }
        if !name.is_empty() {
            leaks.push(Leaked { id: format!("call_text_{}", leaks.len()), name, args });
        }
        i = end.max(start + open.len());
    }
}

/// anthropic 形状的参数：`<parameter name="k">v</parameter>`（多个），没有就按 JSON 解析
fn parse_parameters(body: &str) -> String {
    let mut args = Map::new();
    let mut j = 0;
    while let Some(rel) = body[j..].find("<parameter name=\"") {
        let k_at = j + rel + "<parameter name=\"".len();
        let Some(kc) = body[k_at..].find('"') else { break };
        let key = body[k_at..k_at + kc].to_string();
        let Some(gt) = body[k_at + kc..].find('>') else { break };
        let v_at = k_at + kc + gt + 1;
        let Some(vc) = body[v_at..].find("</parameter>") else { break };
        let raw = unescape_xml(body[v_at..v_at + vc].trim());
        args.insert(key, json_or_str(&raw));
        j = v_at + vc + "</parameter>".len();
    }
    if args.is_empty() {
        normalize_args(body)
    } else {
        py::dumps_u(&Value::Object(args))
    }
}

/// 参数正文的 XML 反转义
fn unescape_xml(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

/// 能按 JSON 解析就结构化，不然按字符串
fn json_or_str(raw: &str) -> Value {
    let t = raw.trim();
    serde_json::from_str::<Value>(t).unwrap_or_else(|_| json!(t))
}

fn normalize_args(body: &str) -> String {
    let t = body.trim();
    if t.is_empty() {
        return "{}".into();
    }
    match serde_json::from_str::<Value>(t) {
        Ok(v) => py::dumps_u(&v),
        Err(_) => t.to_string(),
    }
}

/// 从 start（`(`、`[`、`{` 任一）找配对的右括号，跳过字符串内的括号
fn matching(s: &str, start: usize) -> Option<usize> {
    let b = s.as_bytes();
    let mut depth = 0i32;
    let mut quote: Option<u8> = None;
    let mut i = start;
    while i < b.len() {
        let c = b[i];
        match quote {
            Some(q) => {
                if c == b'\\' {
                    i += 2;
                    continue;
                }
                if c == q {
                    quote = None;
                }
            }
            None => match c {
                b'"' | b'\'' => quote = Some(c),
                b'(' | b'[' | b'{' => depth += 1,
                b')' | b']' | b'}' => {
                    depth -= 1;
                    if depth == 0 {
                        return Some(i);
                    }
                }
                _ => {}
            },
        }
        i += 1;
    }
    None
}

// ---------- Python 字面量（gemini 形状） ----------

fn py_args(text: &str) -> Value {
    let mut map = Map::new();
    let mut rest = text;
    for _ in 0..128 {
        let t = rest.trim_start();
        if t.is_empty() {
            break;
        }
        let Some(eq) = t.find('=') else { break };
        let key = t[..eq].trim().to_string();
        if key.is_empty() {
            break;
        }
        let after = &t[eq + 1..];
        let (val, used) = py_parse(after).unwrap_or_else(|| {
            let end = after.find(',').unwrap_or(after.len());
            (json!(after[..end].trim()), end)
        });
        map.insert(key, val);
        let used = used.max(1);
        rest = after.get(used..).unwrap_or("");
        let r = rest.trim_start();
        rest = r.strip_prefix(',').unwrap_or(r);
    }
    Value::Object(map)
}

fn py_parse(s: &str) -> Option<(Value, usize)> {
    let t = s.trim_start();
    let skip = s.len() - t.len();
    let first = *t.as_bytes().first()?;
    match first {
        b'"' | b'\'' => py_string(t, first).map(|(v, n)| (json!(v), skip + n)),
        b'T' if t.starts_with("True") => Some((json!(true), skip + 4)),
        b'F' if t.starts_with("False") => Some((json!(false), skip + 5)),
        b'N' if t.starts_with("None") => Some((Value::Null, skip + 4)),
        b'[' => py_seq(t, b']').map(|(v, n)| (v, skip + n)),
        b'(' => py_seq(t, b')').map(|(v, n)| (v, skip + n)),
        b'{' => py_dict(t).map(|(v, n)| (v, skip + n)),
        _ => {
            let end = t.find(|c: char| c == ',' || c == ')' || c == ']' || c == '}').unwrap_or(t.len());
            let raw = t[..end].trim();
            if raw.is_empty() {
                return None;
            }
            if let Ok(n) = raw.parse::<i64>() {
                return Some((json!(n), skip + end));
            }
            if let Ok(f) = raw.parse::<f64>() {
                return Some((json!(f), skip + end));
            }
            Some((json!(raw), skip + end))
        }
    }
}

/// Python 字符串字面量（含常见转义）
fn py_string(t: &str, quote: u8) -> Option<(String, usize)> {
    let mut out = String::new();
    let mut i = 1;
    let b = t.as_bytes();
    while i < b.len() {
        let c = b[i];
        if c == quote {
            return Some((out, i + 1));
        }
        if c == b'\\' && i + 1 < b.len() {
            let n = b[i + 1];
            match n {
                b'n' => out.push('\n'),
                b'r' => out.push('\r'),
                b't' => out.push('\t'),
                b'0' => out.push('\0'),
                b'x' if i + 3 < b.len() => {
                    let hex = std::str::from_utf8(&b[i + 2..i + 4]).ok()?;
                    let code = u8::from_str_radix(hex, 16).ok()?;
                    out.push(code as char);
                    i += 4;
                    continue;
                }
                other => out.push(other as char),
            }
            i += 2;
            continue;
        }
        let ch = t[i..].chars().next()?;
        out.push(ch);
        i += ch.len_utf8();
    }
    None
}

/// Python 列表/元组
fn py_seq(t: &str, term: u8) -> Option<(Value, usize)> {
    let mut items = vec![];
    let mut i = 1;
    loop {
        let rest = &t[i..];
        let trimmed = rest.trim_start();
        i += rest.len() - trimmed.len();
        if trimmed.as_bytes().first() == Some(&term) {
            return Some((Value::Array(items), i + 1));
        }
        let (v, used) = py_parse(trimmed)?;
        items.push(v);
        i += used.max(1);
        let rest = &t[i..];
        let trimmed = rest.trim_start();
        i += rest.len() - trimmed.len();
        if trimmed.starts_with(',') {
            i += 1;
        } else if trimmed.as_bytes().first() == Some(&term) {
            return Some((Value::Array(items), i + 1));
        } else {
            return None;
        }
    }
}

/// Python 字典
fn py_dict(t: &str) -> Option<(Value, usize)> {
    let mut map = Map::new();
    let mut i = 1;
    loop {
        let rest = &t[i..];
        let trimmed = rest.trim_start();
        i += rest.len() - trimmed.len();
        if trimmed.starts_with('}') {
            return Some((Value::Object(map), i + 1));
        }
        let (k, used) = py_parse(trimmed)?;
        i += used.max(1);
        let rest = &t[i..];
        let colon = rest.find(':')?;
        i += colon + 1;
        let rest = &t[i..];
        let (v, used) = py_parse(rest)?;
        i += used.max(1);
        let key = match k {
            Value::String(s) => s,
            other => py::str_of(&other),
        };
        map.insert(key, v);
        let rest = &t[i..];
        let trimmed = rest.trim_start();
        i += rest.len() - trimmed.len();
        if trimmed.starts_with(',') {
            i += 1;
        } else if trimmed.starts_with('}') {
            return Some((Value::Object(map), i + 1));
        } else {
            return None;
        }
    }
}

/// `default_api.名字(k=v, …)`（参数从 JSON 还原成 Python 字面量）
fn render_python_call(name: &str, raw_args: &str) -> String {
    let Ok(Value::Object(o)) = serde_json::from_str::<Value>(raw_args) else {
        return format!("default_api.{name}()");
    };
    let kwargs: Vec<String> = o.iter().map(|(k, v)| format!("{k}={}", py_lit(v))).collect();
    format!("default_api.{name}({})", kwargs.join(", "))
}

fn py_lit(v: &Value) -> String {
    match v {
        Value::Null => "None".into(),
        Value::Bool(true) => "True".into(),
        Value::Bool(false) => "False".into(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => format!(
            "\"{}\"",
            s.replace('\\', "\\\\")
                .replace('"', "\\\"")
                .replace('\n', "\\n")
                .replace('\r', "\\r")
                .replace('\t', "\\t")
                .replace('`', "\\x60")
        ),
        Value::Array(a) => format!("[{}]", a.iter().map(py_lit).collect::<Vec<_>>().join(", ")),
        Value::Object(o) => format!(
            "{{{}}}",
            o.iter().map(|(k, v)| format!("\"{k}\": {}", py_lit(v))).collect::<Vec<_>>().join(", ")
        ),
    }
}

// ---------- 流式显示 ----------

/// 边收边显示时，正文里前多少个字节可以先给用户看。
/// 尾部是方言标记前缀、或调用块还没闭合时，先压住不给用户看。
pub fn visible(text: &str, d: Dialect) -> usize {
    let p = profile(d);
    let mut cut = text.len();
    let mut markers: Vec<&str> = vec![p.call_open, p.call_close];
    if let Some((a, b)) = p.wrapper {
        markers.push(a);
        markers.push(b);
    }
    if !p.arg_sep.is_empty() {
        markers.push(p.arg_sep);
    }
    if !p.arg_key.0.is_empty() {
        markers.push(p.arg_key.0);
        markers.push(p.arg_key.1);
        markers.push(p.arg_value.0);
        markers.push(p.arg_value.1);
    }
    match p.shape {
        Shape::AttributeXml => markers.extend(["<tool_call", "<tool_call name=\"", "</tool_call>"]),
        Shape::AnthropicXml => markers.extend(["<invoke", "<invoke name=\"", "</invoke>", "<parameter"]),
        _ => {}
    }
    let bytes = text.as_bytes();
    for m in markers {
        if m.is_empty() {
            continue;
        }
        let mb = m.as_bytes();
        let max = mb.len().saturating_sub(1).min(bytes.len());
        for len in (1..=max).rev() {
            if !text.is_char_boundary(bytes.len() - len) {
                continue;
            }
            if mb.starts_with(&bytes[bytes.len() - len..]) {
                cut = cut.min(bytes.len() - len);
                break;
            }
        }
    }
    // 调用块开始标记之后还没见到结束标记：整段先压住
    if let Some(i) = text.rfind(p.call_open)
        && text[i + p.call_open.len()..].find(p.call_close).is_none()
    {
        cut = cut.min(i);
    }
    // 调用块开始标记一旦出现就压住后续（完整调用也由 split 清理，标记绝不推到前端）
    let mut openers: Vec<&str> = vec![
        p.call_open,
        "<tool_call",
        "<tool_call name=\"",
        "<invoke",
        "<invoke name=\"",
        "```tool_code",
        "```thinking",
        "```tool_outputs",
        "[已调用工具",
    ];
    if let Some((a, _)) = p.wrapper {
        openers.push(a);
    }
    for marker in openers {
        if marker.is_empty() {
            continue;
        }
        if let Some(i) = text.find(marker) {
            cut = cut.min(i);
        }
    }
    cut
}

/// 删掉若干区间（重叠的跳过），返回清理后的正文
fn remove_ranges(text: &str, mut ranges: Vec<(usize, usize)>) -> String {
    ranges.retain(|(s, e)| s <= e && *e <= text.len());
    ranges.sort_by_key(|r| r.0);
    let mut out = String::with_capacity(text.len());
    let mut cur = 0;
    for (s, e) in ranges {
        if s < cur {
            continue;
        }
        out.push_str(&text[cur..s]);
        cur = e;
    }
    out.push_str(&text[cur..]);
    out.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_models() {
        assert_eq!(resolve("glm-5.3-flash"), Some(Dialect::Glm));
        assert_eq!(resolve("deepseek-chat"), Some(Dialect::Deepseek));
        assert_eq!(resolve("kimi-k2"), Some(Dialect::Kimi));
        assert_eq!(resolve("qwen3-max"), Some(Dialect::Qwen));
        assert_eq!(resolve("claude-sonnet-4"), Some(Dialect::Anthropic));
        assert_eq!(resolve("gemini-2.5-pro"), Some(Dialect::Gemini));
        assert_eq!(resolve("gpt-4o"), None);
    }

    #[test]
    fn flatten_glm_and_parse_back() {
        let mut msgs = vec![
            json!({"role":"assistant","content":"","tool_calls":[{"id":"c1","type":"function","function":{"name":"browser_open","arguments":"{\"url\":\"https://a.com\"}"}}]}),
            json!({"role":"tool","tool_call_id":"c1","content":"标题 A"}),
        ];
        flatten_tool_history(&mut msgs, Dialect::Glm);
        assert!(msgs[0].get("tool_calls").is_none());
        let text = msgs[0]["content"].as_str().unwrap().to_string();
        assert!(text.contains("<arg_key>url</arg_key>"));
        let (clean, leaks) = split(&text, Dialect::Glm);
        assert_eq!(clean, "");
        assert_eq!(leaks.len(), 1);
        assert_eq!(leaks[0].name, "browser_open");
        assert!(leaks[0].args.contains("https://a.com"));
        assert!(msgs[1]["content"].as_str().unwrap().contains("<observation>"));
    }

    #[test]
    fn parse_deepseek_and_gemini() {
        let text = format!("{DS_CALLS_BEGIN}{DS_CALL_BEGIN}web_search{DS_SEP}{{\"q\":\"x\"}}{DS_CALL_END}{DS_CALLS_END}");
        let (clean, leaks) = split(&text, Dialect::Deepseek);
        assert_eq!(clean, "");
        assert_eq!(leaks.len(), 1);
        assert_eq!(leaks[0].name, "web_search");
        let g = "```tool_code\ndefault_api.read_file(path=\"/tmp/a.md\", n=2)\n```";
        let (clean, leaks) = split(g, Dialect::Gemini);
        assert_eq!(clean, "");
        assert_eq!(leaks[0].name, "read_file");
        let args: Value = serde_json::from_str(&leaks[0].args).unwrap();
        assert_eq!(args["path"], "/tmp/a.md");
        assert_eq!(args["n"], 2);
    }

    #[test]
    fn roundtrip_all_dialects() {
        let all = [
            Dialect::Yuan,
            Dialect::Anthropic,
            Dialect::Qwen,
            Dialect::Hermes,
            Dialect::Deepseek,
            Dialect::Glm,
            Dialect::Kimi,
            Dialect::Mistral,
            Dialect::Llama,
            Dialect::Phi,
            Dialect::Gemma,
            Dialect::Cohere,
            Dialect::Aly,
            Dialect::Minimax,
            Dialect::Harmony,
            Dialect::Gemini,
        ];
        for d in all {
            let mut msgs = vec![
                json!({"role":"assistant","content":"继续","tool_calls":[{"id":"c1","type":"function","function":{"name":"browser_open","arguments":"{\"url\":\"https://a.com\",\"index\":2}"}}]}),
                json!({"role":"tool","tool_call_id":"c1","content":"ok"}),
            ];
            flatten_tool_history(&mut msgs, d);
            assert!(msgs[0].get("tool_calls").is_none(), "{d:?} 改写后不该留 tool_calls");
            assert_eq!(msgs[1]["role"], "user", "{d:?} 结果要转成 user 文本");
            let text = msgs[0]["content"].as_str().unwrap().to_string();
            let (clean, leaks) = split(&text, d);
            assert!(clean.is_empty() || !clean.contains("browser_open"), "{d:?} 调用块没清干净：{clean}");
            assert_eq!(leaks.len(), 1, "{d:?} 应解析出 1 个调用，实际 {} 内容：{text}", leaks.len());
            assert_eq!(leaks[0].name, "browser_open", "{d:?} 实际解析：{} 原文：{text}", leaks[0].name);
            let args: Value = serde_json::from_str(&leaks[0].args).unwrap();
            assert_eq!(args["url"], "https://a.com", "{d:?} 参数：{}", leaks[0].args);
            assert_eq!(args["index"], 2, "{d:?} 参数：{}", leaks[0].args);
        }
    }

    #[test]
    fn parse_mixed_shapes_and_empty_args() {
        // glm 方言但参数写成 JSON：照样认出来
        let t = "<tool_call>dispatch\n{\"goal\":\"x\",\"mode\":\"heavy\"}</tool_call>";
        let (clean, leaks) = split(t, Dialect::Glm);
        assert_eq!(clean, "");
        assert_eq!(leaks.len(), 1);
        assert_eq!(leaks[0].name, "dispatch");
        assert!(leaks[0].args.contains("\"goal\""));
        // glm 方言但整块是属性式形状：兜底识别
        let t = "<tool_call name=\"dispatch\">{\"goal\":\"y\"}</tool_call>";
        let (_, leaks) = split(t, Dialect::Glm);
        assert_eq!(leaks.len(), 1);
        assert_eq!(leaks[0].name, "dispatch");
        // glm 方言但整块是 json 标签形状：兜底识别
        let t = "<tool_call>{\"name\":\"dispatch\",\"arguments\":{\"goal\":\"z\"}}</tool_call>";
        let (_, leaks) = split(t, Dialect::Glm);
        assert_eq!(leaks.len(), 1);
        assert_eq!(leaks[0].name, "dispatch");
        // 只有名字没有参数：调用不能丢，交给执行层报缺失参数
        let t = "<tool_call>browser_open</tool_call>";
        let (_, leaks) = split(t, Dialect::Glm);
        assert_eq!(leaks.len(), 1);
        assert_eq!(leaks[0].name, "browser_open");
        assert_eq!(leaks[0].args, "{}");
    }

    #[test]
    fn visible_holds_partial_marker() {
        assert_eq!(visible("你好<tool_ca", Dialect::Yuan), "你好".len());
        assert_eq!(visible("你好", Dialect::Yuan), "你好".len());
        assert_eq!(visible("<tool_call name=\"a\">{}", Dialect::Yuan), 0);
    }

    #[test]
    fn unclosed_complete_dialect_call_is_executed_and_removed() {
        let t = "处理中\n<tool_call name=\"save_page\">{\"title\":\"周报\"}";
        let out = split_detailed(t, Dialect::Yuan);
        assert_eq!(out.clean, "处理中");
        assert!(!out.truncated);
        assert_eq!(out.calls.len(), 1);
        assert_eq!(out.calls[0].name, "save_page");

        let t = "处理中\n<tool_call>save_page\n<arg_key>title</arg_key><arg_value>\"周报\"</arg_value>";
        let out = split_detailed(t, Dialect::Glm);
        assert_eq!(out.clean, "处理中");
        assert!(!out.truncated);
        assert_eq!(out.calls.len(), 1);
        assert_eq!(out.calls[0].name, "save_page");

        let t = "处理中\n```tool_code\ndefault_api.save_page(title=\"周报\")";
        let out = split_detailed(t, Dialect::Gemini);
        assert_eq!(out.clean, "处理中");
        assert!(!out.truncated);
        assert_eq!(out.calls.len(), 1);
        assert_eq!(out.calls[0].name, "save_page");
    }

    #[test]
    fn truncated_dialect_call_is_removed_and_marked() {
        let t = "处理中\n<tool_call name=\"save_page\">{\"title\":\"周";
        let out = split_detailed(t, Dialect::Yuan);
        assert_eq!(out.clean, "处理中");
        assert!(out.truncated);
        assert!(out.calls.is_empty());
        assert!(!out.clean.contains("<tool_call"));

        let t = "处理中\n<tool_call>save_page\n<arg_key>title</arg_key><arg_value>\"周";
        let out = split_detailed(t, Dialect::Glm);
        assert_eq!(out.clean, "处理中");
        assert!(out.truncated);
        assert!(out.calls.is_empty());
        assert!(!out.clean.contains("<arg_key>"));

        let t = "处理中\n<｜tool▁call▁begin｜>save_page<｜tool▁sep｜>{\"title\":\"周";
        let out = split_detailed(t, Dialect::Deepseek);
        assert_eq!(out.clean, "处理中");
        assert!(out.truncated);
        assert!(out.calls.is_empty());
        assert!(!out.clean.contains("tool\u{2581}call"));
    }

    #[test]
    fn partial_trailing_dialect_marker_is_removed() {
        let t = "已完成\n<tool_call name=\"save";
        let out = split_detailed(t, Dialect::Yuan);
        assert_eq!(out.clean, "已完成");
        assert!(out.truncated);
    }
}
