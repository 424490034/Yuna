//! Worker：隔离的 ReAct 循环，带工具，单独执行一个任务。模型流式输出，每一步都记进任务过程（tasklog）。

use crate::computer::tools as ctools;
use crate::registry::{self, Call, Out, WORKER};
use crate::task::Task;
use crate::tasklog::{self, Log, StepRef};
use crate::{approvals, bots, config, dialect, dsml, i18n, memories, memory, providers, py, router, stream_guard, taskstore, watchdog};
use futures::future::join_all;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::Semaphore;

pub const WORKER_PROMPT: &str = "你是执行任务的 Worker。用工具查证事实，给出结论时附上来源链接。
工具名只能从本轮给你的工具清单里原样选。清单里没有的名字（例如 mcp__filesystem_read、read、write、edit、bash、ls）在你这里不存在，调用只会返回「未知工具」，不要重试同一个名字；要读写文件时用清单内的工具（开发任务用 ide_delegate 交给 IDE）。
清单里没有 run_code/quick_code 时表示本机没有可用的代码沙箱（Windows 常见）：需要跑代码或跑命令的开发任务，改用 ide_delegate 交给 IDE；纯问答不需要真的执行，直接推理作答。名字带前缀（如 memory__search）不代表清单里有它——查记忆用清单里的 search_memory。
需要读写用户的外部服务（应用）时，使用名字带“应用名__”前缀的工具；任务里写了“@应用名”就必须用那个应用。
任务里写了按技能 /名字 做、却没附上做法或要用技能带的文件时，先用 use_skill 取。
写操作会先请用户确认；被拒绝时不要换个工具绕过去，按用户的意见调整或说明无法完成。
算数、日期、单位换算、统计和处理数据，有 run_code 时用它在沙箱里跑代码算，不要心算。
完成后直接输出最终答案（{lang}，简洁、结构清晰）。今天是 {date}。";

fn answer_lang() -> &'static str {
    if i18n::lang() == "en" { "默认用英文，任务是用别的语言写的就用那种语言" } else { "中文" }
}

pub const APPLET_GUIDE: &str = "做小应用（可交互的界面）时 format=html 并填 app，页面里直接用 window.osa（服务器会自动注入，不用引脚本）：
  osa.call(工具名, 参数对象) → 文字结果（只能用 app.tools 里列的工具；要确认的会弹卡片）；
  osa.send(文字) 替用户给你发一条消息（要 app.chat=true），你会像收到用户消息一样接着处理；
  osa.store.get(键) / set(键, 值) / all() / remove(键) 读写这个小应用的数据，你用 page_data 工具也能读写同一份数据，
  osa.on('data', fn) 在数据被改时收到通知。页面高度会自动适应内容，不要写死 100vh；不要用 fetch，外网和接口都连不上。
用户在对话里会直接看到小应用并能操作，所以回复里附上链接就行，不用复述界面内容。";

fn page_hint() -> String {
    format!("任务要求做成页面或报告时，用 save_page 保存，最终答案里附上返回的链接。\n{APPLET_GUIDE}")
}

pub const FILE_HINT: &str =
    "要把电脑里的文件（截图、画好的图、做好的表格和文档）交给用户时用 send_file，它们会显示在任务结果下面；不要自己拼下载链接。";

pub async fn run_worker(task: Arc<Task>, goal: String, label: String) -> anyhow::Result<String> {
    let claim = format!("{}:{label}", task.id);
    let who = memory::Who { bot_id: Some(task.bot_id), chat_id: Some(task.chat_id), task_id: Some(task.id) };
    // Worker 生命周期内持有的电脑槽位：任务取消时 Worker future 被丢弃，持有器随之 Drop 并释放槽位
    let slot = ctools::SlotHolder::new();
    let t2 = task.clone();
    let slot2 = slot.clone();
    let fut = async move {
        let r = run_inner(t2.clone(), &goal, &label).await;
        slot2.release().await;
        ctools::release().await;
        r
    };
    ctools::CLAIM.scope(claim, ctools::SLOT.scope(slot, memory::WHO.scope(who, fut))).await
}

/// 流式调用一次模型，思考和正文边收边写进任务过程。返回这一轮的 assistant 消息
pub async fn reply(
    task: &Arc<Task>,
    log: &Log,
    role: &str,
    client: &providers::Client,
    model: &str,
    msgs: &[Value],
    tools: Option<&[Value]>,
) -> anyhow::Result<Value> {
    let t0 = Instant::now();
    let d = dialect::resolve(model);
    // 续写时只改本次请求的消息副本，不污染调用方的历史消息
    let mut req_msgs: Vec<Value> = msgs.to_vec();
    let mut reasoning = String::new();
    let mut calls: BTreeMap<i64, (String, String, String)> = BTreeMap::new();
    let mut usage: Option<Value> = None;
    let mut first: Option<Instant> = None;
    let mut think: Option<StepRef> = None;
    let mut text: Option<StepRef> = None;
    let rec = || memory::UsageRec {
        task_id: Some(task.id),
        bot_id: Some(task.bot_id),
        chat_id: Some(task.chat_id),
        ms: Some(t0.elapsed().as_secs_f64() * 1000.0),
        ..Default::default()
    };
    let say = |piece: &str, think: &Option<StepRef>, text: &mut Option<StepRef>| {
        if let Some(th) = think {
            log.finish(th, "done", None, None);
        }
        if text.as_ref().is_none_or(|t| t.lock().status != "running") {
            *text = Some(log.start("text", "", "", "running"));
        }
        log.append(text.as_ref().unwrap(), piece);
    };
    let mut final_clean = String::new();
    let mut final_leaked = vec![];
    let mut final_truncated = false;
    let mut emitted = String::new();
    let mut raw_sent = 0usize;
    for attempt in 0..=stream_guard::MAX_CONTINUATIONS {
        let mut attempt_raw = String::new();
        let mut body = json!({"model": model, "messages": &req_msgs, "stream": true, "stream_options": {"include_usage": true}});
        if let Some(ts) = tools.filter(|t| !t.is_empty()) {
            body["tools"] = json!(ts);
        }
        for (k, v) in config::call_kwargs(role) {
            body[k] = v;
        }
        let mut stream = match client.stream(body).await {
            Ok(s) => s,
            Err(e) => {
                memory::record_error(role, model, &providers::explain(&e, &e.origin), rec());
                return Err(e.into());
            }
        };
        let mut finish: Option<String> = None;
        loop {
            let chunk = match stream.next().await {
                None => break,
                Some(Ok(c)) => c,
                Some(Err(e)) => {
                    memory::record_error(role, model, &providers::explain(&e, &e.origin), rec());
                    return Err(e.into());
                }
            };
            task.touch();
            if chunk.get("usage").is_some_and(|u| !u.is_null()) {
                usage = Some(chunk["usage"].clone());
            }
            if let Some(r) = stream_guard::finish_reason_of(&chunk) {
                finish = Some(r);
            }
            let Some(delta) = chunk["choices"].as_array().and_then(|c| c.first()).map(|c| c["delta"].clone()) else { continue };
            let rc = delta["reasoning_content"].as_str().unwrap_or("");
            let dc = delta["content"].as_str().unwrap_or("");
            let tcs = delta["tool_calls"].as_array().cloned().unwrap_or_default();
            if first.is_none() && (!dc.is_empty() || !rc.is_empty() || !tcs.is_empty()) {
                first = Some(Instant::now());
            }
            if !rc.is_empty() {
                reasoning.push_str(rc);
                if think.as_ref().is_none_or(|t| t.lock().status != "running") {
                    think = Some(log.start("think", "", "", "running"));
                }
                log.append(think.as_ref().unwrap(), rc);
            }
            if !dc.is_empty() {
                attempt_raw.push_str(dc);
                // 仅首轮边收边显示；续写轮次在整段清理后统一补齐，避免截断标记中途闪现
                if attempt == 0 {
                    let n = dsml::visible(&attempt_raw);
                    let n = d.map_or(n, |dd| n.min(dialect::visible(&attempt_raw, dd)));
                    if n > raw_sent {
                        let piece = attempt_raw[raw_sent..n].to_string();
                        emitted.push_str(&piece);
                        say(&piece, &think, &mut text);
                        raw_sent = n;
                    }
                }
            }
            for tc in tcs {
                let idx = tc["index"].as_i64().unwrap_or(0);
                let c = calls.entry(idx).or_default();
                if let Some(id) = tc["id"].as_str().filter(|s| !s.is_empty()) {
                    c.0 = id.to_string();
                }
                if tc["function"].is_object() {
                    c.1.push_str(tc["function"]["name"].as_str().unwrap_or(""));
                    c.2.push_str(tc["function"]["arguments"].as_str().unwrap_or(""));
                }
            }
        }
        memory::record_usage(
            role,
            model,
            usage.as_ref(),
            memory::UsageRec {
                task_id: Some(task.id),
                bot_id: Some(task.bot_id),
                chat_id: Some(task.chat_id),
                ms: Some(t0.elapsed().as_secs_f64() * 1000.0),
                ttft: first.map(|f| (f - t0).as_secs_f64() * 1000.0),
                ..Default::default()
            },
        );
        // 统一清理 DSML 与方言泄漏调用：未闭合完整调用仍执行，截断调用只清理并触发续写
        let outcome = stream_guard::clean_reply(&attempt_raw, d);
        final_clean.push_str(&outcome.clean);
        let calls_ready = if calls.is_empty() {
            !outcome.leaked.is_empty()
        } else {
            stream_guard::has_complete_calls(&calls)
        };
        final_leaked.extend(outcome.leaked);
        let truncated = !calls_ready
            && (outcome.truncated || finish.as_deref() == Some("length") || !calls.is_empty());
        final_truncated = truncated;
        if attempt == stream_guard::MAX_CONTINUATIONS || !stream_guard::needs_continue(finish.as_deref(), truncated, calls_ready) {
            // 截断的原生调用参数不可执行：丢弃，绝不把半截参数当完整调用去执行
            if !calls_ready {
                calls.clear();
            }
            break;
        }
        if !calls_ready {
            calls.clear();
            final_leaked.clear();
        }
        log.note(
            &t!("模型回复被截断或工具调用不完整，正在自动续写（第 {n} 次）", n = attempt + 1),
            "done",
        );
        stream_guard::append_continuation(&mut req_msgs, &attempt_raw, truncated, attempt + 1);
    }
    // 统一补齐尚未写入任务过程的正文（续写轮次或首轮被截断时）
    let piece = stream_guard::flush_suffix(&final_clean, &emitted).to_string();
    if !piece.is_empty() {
        emitted.push_str(&piece);
        say(&piece, &think, &mut text);
    }
    // 续写耗尽仍被截断且没有可执行调用：明确提示用户，不把半截内容当完整结果
    if final_truncated && calls.is_empty() && final_leaked.is_empty() {
        final_clean.push_str(stream_guard::TRUNCATED_NOTICE);
        say(stream_guard::TRUNCATED_NOTICE, &think, &mut text);
    }
    let content = final_clean;
    let leaked = final_leaked;
    let has_tools = tools.is_some_and(|t| !t.is_empty());
    if calls.is_empty() && has_tools {
        // 泄漏调用照常执行：名字不认识时执行层会回「未知工具 + 可用清单」，模型能自纠；
        // 静默丢弃会让模型以为调用已成功（实测出现过编造「已派发」的情况）
        for (k, l) in leaked.into_iter().enumerate() {
            eprintln!("[方言] 正文泄漏调用 {}（参数 {}）→ 按真实调用执行", l.name, py::head(&l.args, 120));
            calls.insert(k as i64, (l.id, l.name, l.args));
        }
    }
    if let Some(th) = &think {
        log.finish(th, "done", None, None);
    }
    if let Some(tx) = &text {
        log.finish(tx, "done", None, Some(if calls.is_empty() { "answer" } else { "say" }));
    }
    let mut msg = json!({"role": "assistant"});
    if !content.is_empty() {
        msg["content"] = json!(content);
    }
    if !reasoning.is_empty() {
        msg["reasoning_content"] = json!(reasoning);
    }
    if !calls.is_empty() {
        msg["tool_calls"] = json!(
            calls
                .iter()
                .map(|(k, (id, name, args))| json!({
            "id": if id.is_empty() { format!("call_{k}") } else { id.clone() }, "type": "function",
            "function": {"name": name, "arguments": if args.is_empty() { "{}" } else { args }}}))
                .collect::<Vec<_>>()
        );
    }
    Ok(msg)
}

fn progress_text(tool: &registry::Tool, name: &str, args: &Value) -> String {
    match &tool.progress {
        Some(p) => p(args),
        None => {
            let q = if py::truthy(&args["query"]) { &args["query"] } else { &args["url"] };
            let q = if q.is_null() { String::new() } else { py::str_of(q) };
            format!("{name} {}", py::head(&q, 60))
        }
    }
}

/// 执行一个工具调用，返回 (给模型的结果, 这一步的状态)
async fn call_tool(
    task: &Arc<Task>,
    log: &Log,
    step: &StepRef,
    name: &str,
    raw: &str,
    env: &Value,
    shots: &mut Vec<ctools::Shot>,
) -> (String, String) {
    let args: Value = match serde_json::from_str(if raw.is_empty() { "{}" } else { raw }) {
        Ok(v) => v,
        Err(e) => return (format!("工具出错：{e}"), "error".into()),
    };
    let progress = |text: String| {
        {
            let mut s = task.st.lock();
            s.last_action = text.clone();
            // 排队等电脑、等浏览器窗口这类“有动静”的状态也算进展：Watchdog 只该杀真正卡死的任务
            s.last_progress = py::now();
        }
        log.update(step, Some(&text), None);
        router::progress(task);
    };
    // 重启时说不准有没有做成的写操作又要做一次：一律先问（“总是允许”的规则这次不算）
    let open = task.doubts.lock().iter().position(|d| d.settled.is_none() && d.tool == name);
    if let Some(i) = open {
        let d = task.doubts.lock()[i].clone();
        let checked = task.last_say.lock().clone();
        let extra = json!({"doubt": {"started": d.started, "tool": d.tool, "args": d.args, "checked": checked, "why": d.why}});
        log.update(step, None, Some("waiting"));
        let (ok, note, after) =
            approvals::request_with(task, name, &args, approvals::Req { once: true, ..Default::default() }, &extra).await;
        log.update(step, None, Some("running"));
        let how = match (ok, note.trim()) {
            (true, _) => "redo",
            (false, "done") => "done",
            (false, "stop") => "stop",
            _ => "skip",
        };
        if let Some(x) = task.doubts.lock().get_mut(i) {
            x.settled = Some(how.to_string());
        }
        taskstore::save_doubts(task);
        match how {
            "redo" => {
                return run_tool(task, log, step, name, after, env, shots, &progress, true).await;
            }
            "done" => return ("用户确认这一步之前已经做成，不用再做。".into(), "done".into()),
            "stop" => {
                router::cancel(task.id, &t!("用户在确认卡片上让任务停下"));
                return ("用户让任务停下。".into(), "rejected".into());
            }
            _ => return (format!("用户拒绝了这个操作，没有执行。{note}").trim().to_string(), "rejected".into()),
        }
    }
    run_tool(task, log, step, name, args, env, shots, &progress, false).await
}

/// 执行工具（confirmed：已经确认过，不再按规则问）
#[allow(clippy::too_many_arguments)]
async fn run_tool(
    task: &Arc<Task>,
    log: &Log,
    step: &StepRef,
    name: &str,
    args: Value,
    env: &Value,
    shots: &mut Vec<ctools::Shot>,
    progress: &(dyn Fn(String) + Sync),
    confirmed: bool,
) -> (String, String) {
    if ctools::is_name(name) {
        let (out, shot) = ctools::call(task, name, &args, progress, None).await;
        if let Some(s) = shot {
            shots.push(s);
        }
        return (out, "done".into());
    }
    let tool = match registry::available(name, WORKER, env) {
        Some(t) => t,
        None => {
            // 应用的工具、而应用还在连（服务刚重启，应用是在后台连的）：等它连上再看一次，免得把“还没连上”当成“没有这个工具”
            if name.contains("__") {
                crate::taskstore::wait_apps().await;
            }
            match registry::available(name, WORKER, env) {
                Some(t) => t,
                None => {
                    // 模型有时给工具名加不存在的前缀（mcp__、memory__、应用__；受 system prompt 的“应用__工具”约定影响）。
                    // 对齐 omp 的做法：按 __ 边界逐段重铸候选名，唯一命中才采纳（歧义不猜），命中后按规范名执行。
                    let mut candidates: Vec<String> = vec![];
                    if name.contains("__") {
                        let parts: Vec<&str> = name.split("__").collect();
                        for i in 1..parts.len() {
                            let candidate = parts[i..].join("__");
                            if !candidate.is_empty() && registry::available(&candidate, WORKER, env).is_some() {
                                candidates.push(candidate);
                            }
                        }
                        // 电脑工具不在 registry（走 ctools）：也认作候选
                        for i in 1..parts.len() {
                            let candidate = parts[i..].join("__");
                            if !candidate.is_empty() && ctools::is_name(&candidate) && !candidates.contains(&candidate) {
                                candidates.push(candidate);
                            }
                        }
                    }
                    if candidates.is_empty() && !name.contains("__") {
                        // 模型直接写应用工具的本名（如 read_wiki_structure，而注册名是 deepwiki__read_wiki_structure）：
                        // 按 "__本名" 后缀找，唯一命中才采纳（对齐 omp 的唯一候选规则，歧义不猜）
                        let names: Vec<String> = registry::schemas(WORKER, env)
                            .iter()
                            .filter_map(|s| s["function"]["name"].as_str().map(String::from))
                            .collect();
                        let suffix = format!("__{name}");
                        let hits: Vec<String> = names.into_iter().filter(|n| n.ends_with(&suffix)).collect();
                        if hits.len() == 1 {
                            candidates.push(hits[0].clone());
                        } else if hits.len() > 1 {
                            return (
                                format!("未知工具 {name}（{} 都匹配，请写全名，比如 {}）。", hits.join("、"), hits[0]),
                                "error".into(),
                            );
                        }
                    }
                    match candidates.as_slice() {
                        [one] => {
                            // 唯一命中：按规范名执行（omp：命中后把调用重写为规范名，历史一致）
                            if ctools::is_name(one) {
                                progress(t!("{name}（模型写的是 {given}）", name = one, given = name));
                                let (out, shot) = ctools::call(task, one, &args, progress, None).await;
                                if let Some(s) = shot {
                                    shots.push(s);
                                }
                                return (out, "done".into());
                            }
                            return Box::pin(run_tool(task, log, step, one, args, env, shots, progress, confirmed)).await;
                        }
                        [] => {
                            // 没命中：报错带建议（关键词段/前后缀匹配，最多 3 个）+ 可用工具清单，模型才能自纠
                            let mut names: Vec<String> =
                                registry::schemas(WORKER, env).iter().filter_map(|s| s["function"]["name"].as_str().map(String::from)).collect();
                            names.extend(ctools::names());
                            names.sort();
                            names.dedup();
                            let suggestions = suggest_tools(&name, &names);
                            let hint = names.join("、");
                            let suggest = if suggestions.is_empty() {
                                String::new()
                            } else {
                                format!("你是想用 {} 吗？", suggestions.join(" 或 "))
                            };
                            // 同一个未知工具被反复调用：把「清单外不存在」说硬一点，让它换用清单内的工具，
                            // 而不是换个写法继续撞（watchdog 已不再因未知工具的重复调用杀任务，这里负责纠偏）
                            let repeats = {
                                let s = task.st.lock();
                                s.recent_calls
                                    .iter()
                                    .rev()
                                    .skip(1)
                                    .take_while(|x| {
                                        x.split_once('|')
                                            .map(|(_, rest)| rest.starts_with(&format!("{name}:")))
                                            .unwrap_or(false)
                                    })
                                    .count()
                            };
                            let prefix = if repeats >= 1 {
                                format!("再提醒一次：{name} 不在你的工具清单里，不要再用这个名字。")
                            } else {
                                String::new()
                            };
                            return (format!("{prefix}未知工具 {name}。{suggest}可用的工具有：{hint}"), "error".into());
                        }
                        _ => {
                            return (format!("未知工具 {name}（{} 都匹配，不确定用哪个，请写全名）。", candidates.join("、")), "error".into());
                        }
                    }
                }
            }
        }
    };
    progress(progress_text(&tool, name, &args));
    let mut args = args;
    if !confirmed && tool.gated && approvals::decide(name, None, &args).0 {
        log.update(step, None, Some("waiting"));
        let (ok, note, after) = approvals::request(task, name, &args, approvals::Req::default()).await;
        if !ok {
            return (format!("用户拒绝了这个操作，没有执行。{note}").trim().to_string(), "rejected".into());
        }
        args = after;
        log.update(step, None, Some("running"));
    }
    let bot = bots::get(task.bot_id).unwrap_or(json!({"id": task.bot_id}));
    let call = Call {
        scope: WORKER,
        bot,
        chat_id: task.chat_id,
        private_chat_id: if task.approval_chat_id != 0 { task.approval_chat_id } else { task.chat_id },
        args,
        task: Some(task.clone()),
        post: None,
        files: task.files.clone(),
        apps: task.apps.clone(),
        env: env.clone(),
    };
    let run = tool.run.clone();
    // 工具 panic 了也当成工具出错，别把任务弄挂
    use futures::FutureExt;
    match std::panic::AssertUnwindSafe(watchdog::TASK.scope(task.clone(), run(call))).catch_unwind().await {
        Ok(Out::Text(s)) => (s, "done".into()),
        Ok(Out::Pic(s, png, cap)) => {
            shots.push(ctools::Shot { png, caption: Some(cap) });
            (s, "done".into())
        }
        Ok(Out::Shot(s, png)) => {
            if let Some(p) = png {
                shots.push(ctools::Shot::page(p));
            }
            (s, "done".into())
        }
        Err(_) => ("工具出错：内部错误".into(), "error".into()),
    }
}

/// 工具自己报了超时、连接断了这类错（应用那头可能其实做成了）
fn maybe_done(out: &str) -> bool {
    let head = py::head(out, 400).to_lowercase();
    (head.contains("出错") || head.contains("error") || head.contains("失败") || head.contains("failed"))
        && ["timeout", "timed out", "超时", "connection", "连接", "连不上", "broken pipe", "reset by peer", "eof"]
            .iter()
            .any(|k| head.contains(k))
}

/// 这个调用能不能和相邻的只读调用一起跑：能就返回 (组, 同组同时最多几个)
fn lane(call: &Value, env: &Value) -> Option<(String, usize)> {
    let name = call["function"]["name"].as_str().unwrap_or("");
    if ctools::is_name(name) {
        return None;
    }
    let tool = registry::available(name, WORKER, env)?;
    if tool.parallel < 1 {
        return None;
    }
    let raw = call["function"]["arguments"].as_str().unwrap_or("");
    let args: Value = serde_json::from_str(if raw.is_empty() { "{}" } else { raw }).ok()?;
    if !args.is_object() || (tool.gated && approvals::decide(name, None, &args).0) {
        return None;
    }
    Some((if tool.group.is_empty() { tool.name.clone() } else { tool.group.clone() }, tool.parallel))
}

/// 这批调用的工具名是否都在本轮清单里。
/// 未知工具（模型幻觉出的 mcp__filesystem_read、read、bash 等）必然报错且没有副作用，
/// 不能计入「连续重复同一个工具调用」的死循环计数，否则 watchdog 会先杀任务、模型没机会自纠。
fn calls_are_known(calls: &[Value], env: &Value) -> bool {
    calls.iter().all(|c| {
        let n = c["function"]["name"].as_str().unwrap_or("");
        !n.is_empty() && (ctools::is_name(n) || registry::available(n, WORKER, env).is_some())
    })
}

/// 未知工具的建议候选：查询名按分隔符切段（≥4 字符），任一段被候选包含，或前后缀互相包含即命中。
/// 最多返回 3 个，保持顺序（清单顺序即注册顺序，常用的在前）。例：memory__search → search_memory。
fn suggest_tools(name: &str, names: &[String]) -> Vec<String> {
    let lower = name.to_lowercase();
    names
        .iter()
        .filter(|n| {
            let nl = n.to_lowercase();
            lower.split(['_', '-', ':']).filter(|seg| seg.chars().count() >= 4).any(|seg| nl.contains(seg))
                || nl.ends_with(&lower)
                || lower.ends_with(&nl)
        })
        .take(3)
        .cloned()
        .collect()
}

async fn run_calls(task: &Arc<Task>, log: &Log, calls: &[Value], env: &Value) -> Vec<(String, Vec<ctools::Shot>)> {
    let mut results = vec![];
    let mut i = 0;
    while i < calls.len() {
        let mut lanes = vec![lane(&calls[i], env)];
        while lanes[0].is_some() && i + lanes.len() < calls.len() {
            match lane(&calls[i + lanes.len()], env) {
                Some(l) => lanes.push(Some(l)),
                None => break,
            }
        }
        let group = &calls[i..i + lanes.len()];
        let mut steps = vec![];
        // heavy 的几个研究员共用一个 Task：给每条调用记上是谁调的（CLAIM）。
        // 死循环计数也按 Worker 各自维护（loop_counts）：交错调用互相不打断对方的重复计数，
        // 不然真死循环（同一研究员反复发同一调用）会被别的研究员的调用稀释，永远凑不齐“连续 4 条”
        let who = ctools::CLAIM.try_with(|k| k.clone()).unwrap_or_default();
        // 未知工具（模型幻觉出来的 mcp__filesystem_read 之类）不计入死循环计数：
        // 这类调用必然报错、也不会产生副作用，继续累加会让 watchdog 在模型读着错误清单自纠之前就把任务杀掉。
        let all_known = calls_are_known(calls, env);
        {
            let mut s = task.st.lock();
            if !all_known {
                // 清掉该 Worker 的重复计数：别让「已知调用 + 未知调用报错」被误连成连续重复
                s.loop_counts.remove(&who);
            } else {
                let same = format!("{who}|{}", calls.iter().map(|c| format!("{}:{}", c["function"]["name"].as_str().unwrap_or(""), c["function"]["arguments"].as_str().unwrap_or(""))).collect::<Vec<_>>().join("&"));
                let e = s.loop_counts.entry(who.clone()).or_insert((String::new(), 0));
                if e.0 == same {
                    e.1 += 1;
                } else {
                    *e = (same, 1);
                }
            }
        }
        for call in group {
            let name = call["function"]["name"].as_str().unwrap_or("").to_string();
            let raw = call["function"]["arguments"].as_str().unwrap_or("").to_string();
            {
                let mut s = task.st.lock();
                s.recent_calls.push(format!("{who}|{name}:{raw}"));
                let n = s.recent_calls.len();
                if n > 6 {
                    s.recent_calls.drain(..n - 6);
                }
            }
            steps.push(log.start("tool", &name, &py::head(&raw, 2000), "running"));
        }
        let sems: HashMap<String, Arc<Semaphore>> = if group.len() > 1 {
            lanes.iter().flatten().map(|(g, n)| (g.clone(), Arc::new(Semaphore::new(*n)))).collect()
        } else {
            HashMap::new()
        };
        let futs = group.iter().zip(steps.iter()).zip(lanes.iter()).map(|((call, step), ln)| {
            let sem = ln.as_ref().and_then(|(g, _)| sems.get(g).cloned());
            let task = task.clone();
            let log = log.clone();
            let step = step.clone();
            let env = env.clone();
            let name = call["function"]["name"].as_str().unwrap_or("").to_string();
            let raw = call["function"]["arguments"].as_str().unwrap_or("").to_string();
            let call_id = call["id"].clone();
            async move {
                let mut shots = vec![];
                let _permit = match &sem {
                    Some(s) => Some(s.acquire().await),
                    None => None,
                };
                let (mut out, status) = call_tool(&task, &log, &step, &name, &raw, &env, &mut shots).await;
                drop(_permit);
                if maybe_done(&out) && is_write(&name, &raw) {
                    out.push_str("\n（写操作超时或连接断了：这一步可能已经做成了。重做之前先用只读的办法查一下有没有做成。）");
                }
                log.finish(&step, &status, Some(&out), None);
                // 做完一个存一个：整轮做完前重启的话，做完的不用重做
                if env["pages"] == true {
                    taskstore::save_result(&task, &call_id, &py::head(&out, 8000));
                }
                task.touch();
                (out, shots)
            }
        });
        results.extend(join_all(futs).await);
        i += group.len();
    }
    results
}

/// 模型服务临时出错（408、429、5xx、连接断了、超时）：等一会儿重试
fn transient(e: &anyhow::Error) -> bool {
    match e.downcast_ref::<providers::ApiError>() {
        Some(a) => match a.status {
            None => true,
            Some(s) => s == 408 || s == 429 || s >= 500,
        },
        None => false,
    }
}

/// 临时出错后等几秒再试：limits.task_retry_s，默认 15、30、60 秒，第四次还不行才算失败
fn retry_waits() -> Vec<f64> {
    match config::get("limits.task_retry_s") {
        Value::Array(a) => a.iter().filter_map(|v| v.as_f64()).collect(),
        Value::Null => vec![15.0, 30.0, 60.0],
        v => v.as_f64().map(|w| vec![w]).unwrap_or_default(),
    }
}

/// 新的一步：Watchdog 觉得卡住了就取消它
fn new_step(task: &Task) -> tokio_util::sync::CancellationToken {
    let t = tokio_util::sync::CancellationToken::new();
    *task.step.lock() = t.clone();
    t
}

/// 调一次模型，临时出错按 retry_waits 重试。返回 None：这一步卡住了，被 Watchdog 叫停，要从上一步重试
async fn model_step(
    task: &Arc<Task>,
    log: &Log,
    client: &providers::Client,
    model: &str,
    msgs: &[Value],
    tools: Option<&[Value]>,
) -> anyhow::Result<Option<Value>> {
    let waits = retry_waits();
    let mut tries = 0;
    loop {
        // 停服务时存着过程的任务停在这里（Heavy 不存过程，照常做完）
        if task.store && taskstore::stopping() {
            return Err(taskstore::Parked.into());
        }
        let token = new_step(task);
        let r = tokio::select! {
            r = reply(task, log, "worker", client, model, msgs, tools) => r,
            _ = token.cancelled() => return Ok(None),
        };
        match r {
            Ok(m) => return Ok(Some(m)),
            Err(e) if transient(&e) && tries < waits.len() => {
                let wait = waits[tries];
                tries += 1;
                tasklog::end_open(task, "error");
                log.note(
                    &t!(
                        "模型服务临时出错：{error}。{n} 秒后重试（第 {k} 次）",
                        error = providers::brief(&e),
                        n = py::round_n(wait, 1),
                        k = tries
                    ),
                    "error",
                );
                task.touch();
                let end = py::now() + wait.max(0.0);
                while py::now() < end && !token.is_cancelled() && !(task.store && taskstore::stopping()) {
                    tokio::time::sleep(std::time::Duration::from_secs_f64((end - py::now()).clamp(0.0, 0.2))).await;
                }
                task.touch();
            }
            Err(e) => return Err(e),
        }
    }
}

/// 把收件箱里的话（用户补充的、系统的提醒）接进对话，并记进任务过程
fn take_inbox(task: &Arc<Task>, log: &Log, msgs: &mut Vec<Value>) -> bool {
    let got: Vec<crate::task::Note> = std::mem::take(&mut *task.inbox.lock());
    for n in &got {
        msgs.push(json!({"role": "user", "content": n.model}));
        if n.kind == "user" {
            let s = log.start("user", "", "", "running");
            log.finish(&s, "done", Some(&n.shown), None);
        } else {
            log.note(&n.shown, "done");
        }
    }
    !got.is_empty()
}

async fn run_inner(task: Arc<Task>, goal: &str, label: &str) -> anyhow::Result<String> {
    let (client, model) = providers::client_for("worker")?;
    // heavy 的几个研究员共用同一个浏览器（同一台电脑）：同时操作会互相抢页面、
    // 互相把对方的页面导航走（实测 h1 的 browser_open 直接超时），随后各自重试触发死循环检测。
    // 电脑/浏览器操作只交给第一位研究员，其余研究员纯推理（任务交代里已经有目标信息）。
    let heavy_side = label.starts_with('h') && label != "h0";
    let use_pc = config::get_bool("computer.enabled", true) && !heavy_side;
    let pages = label.is_empty();
    let seed = if pages { task.seed.lock().take() } else { None };
    let mut msgs = match seed {
        Some(m) => m,
        None => {
            let mut system = WORKER_PROMPT.replace("{date}", &py::strftime("%Y-%m-%d")).replace("{lang}", answer_lang());
            // 团队子代理：只执行所属成员下派的任务，任务板动作以子代理身份记账
            if let Some(actor) = &task.team_actor {
                system += &format!("\n\n{}", crate::team::subagent_prompt(actor));
            }
            if pages {
                system += &format!("\n{}", page_hint());
            }
            if pages && use_pc {
                system += &format!("\n{FILE_HINT}");
            }
            if use_pc {
                system += &format!("\n\n{}", ctools::system_hint());
            }
            if heavy_side {
                system += "\n\n说明：这次任务由另一位研究员统一操作电脑和浏览器，你这边没有电脑工具。不要调用（或假装调用）电脑、浏览器、Python 等工具；直接基于任务交代与已有信息，从你负责的角度给出独立、完整的分析与方案，结论要具体可落地。";
            }
            // 方言模型：历史里的调用记录被改写成方言文本，提醒模型自己发调用仍走 function calling
            if let Some(d) = dialect::resolve(&model) {
                system += "\n\n";
                system += dialect::hint(d);
            }
            let known = memories::worker_block(task.bot_id);
            if !known.is_empty() {
                system += &format!("\n\n关于用户（长期记忆，做事时遵守其中的偏好）：\n{known}");
            }
            // 任务所属项目的记忆：只有这个项目的任务读到
            if let Some(p) = crate::board::project_of_task(task.id) {
                let pm = memories::project_lines(p);
                if !pm.is_empty() {
                    let name = crate::board::project_label(p).unwrap_or_default();
                    system += &format!("\n\n这个任务属于项目 {name}，项目的记忆（做事时遵守）：\n{pm}");
                }
            }
            // 绑定的工作区（开发助手）：只在绑定目录里干活；路径已不存在的标出来提醒
            let ws = crate::bots::workspaces_of(task.bot_id);
            if !ws.is_empty() {
                let mut lines = vec![];
                for w in &ws {
                    let p = w["path"].as_str().unwrap_or_default();
                    if !p.is_empty() {
                        let ok = std::path::Path::new(p).is_dir();
                        lines.push(format!("- {p}{}{}", if ok { "" } else { "（注意：这个目录现在不存在，调用前先确认，不要在里面写文件）" },
                            w["name"].as_str().filter(|n| !n.is_empty()).map(|n| format!("（{n}）")).unwrap_or_default()));
                    }
                }
                if !lines.is_empty() {
                    system += &format!("\n\n你绑定的工作区（只能在这些目录里读写文件、跑命令，别的目录不要碰）：\n{}", lines.join("\n"));
                }
            }
            vec![json!({"role": "system", "content": system}), json!({"role": "user", "content": goal})]
        }
    };
    let mut env = json!({"scope": WORKER, "pages": pages, "use_pc": use_pc});
    // 只有成员派生的子代理拿团队工具；普通后台任务保持原工具面
    if let Some(actor) = &task.team_actor {
        env["team"] = json!(true);
        env["team_actor"] = json!(actor);
    }
    let mut schemas = registry::schemas(WORKER, &env);
    if use_pc {
        schemas.extend(ctools::schemas());
    }
    let log = Log::new(&task, label);
    // Heavy 的纯推理研究员（h1/h2）：一次性出结论，完全不给工具。
    // 否则模型会自己发明工具名乱调（实测连发 4 次 memory__search），被死循环检测连坐取消整个任务。
    if heavy_side {
        let m = loop {
            match model_step(&task, &log, &client, &model, &msgs, None).await? {
                Some(m) => break m,
                None => {
                    let n = msgs.len();
                    stalled(&task, &log, &mut msgs, n);
                }
            }
        };
        let answer = m["content"].as_str().unwrap_or("").trim().to_string();
        if answer.is_empty() {
            return Err(anyhow::anyhow!(t!("这一份只给了思考没给正文")));
        }
        return Ok(answer);
    }
    // 只有正式的 Worker（不是 Heavy 的草稿）存过程
    let store = pages && task.store;
    let max = config::get_i64("limits.worker_max_steps", 30);
    let resume = task.resume_steps.lock().take().filter(|_| store);
    if let Some(plan) = resume {
        resume_tail(&task, &log, &mut msgs, plan, &env).await;
    }
    // 模型只给思考不给正文的次数（最多提醒两次，避免空转）
    let mut empty_rounds = 0u32;
    for _ in 0..max {
        take_inbox(&task, &log, &mut msgs);
        if store {
            taskstore::save(&task, &msgs);
        }
        // 正在停服务：过程存好了，停在这里（任务留着 running，启动后接着做）
        if store && taskstore::stopping() {
            return Err(taskstore::Parked.into());
        }
        let mark = msgs.len();
        // 方言模型看不懂/不回看原生的 tool 消息历史（历史里的工具结果读不到，会重发已做过的调用）：
        // 把历史 tool_calls / tool 消息按方言形状改写成文本；tools 定义保留，模型照常走 function calling
        if let Some(d) = dialect::resolve(&model) {
            dialect::flatten_tool_history(&mut msgs, d);
        }
        ctools::prune_images(&mut msgs, 2);
        let Some(m) = model_step(&task, &log, &client, &model, &msgs, Some(&schemas)).await? else {
            stalled(&task, &log, &mut msgs, mark);
            continue;
        };
        {
            let mut s = task.st.lock();
            s.steps += 1;
            s.last_progress = py::now();
        }
        // 正文里模仿方言格式写出来的调用，model_step 已经认出来并放进 tool_calls
        let calls = m["tool_calls"].as_array().cloned().filter(|c| !c.is_empty());
        let Some(calls) = calls else {
            task.st.lock().stall_retried = false;
            let answer = m["content"].as_str().unwrap_or("").trim().to_string();
            msgs.push(m);
            // 只有思考没有正文：不能当成功交出去（实测会让审稿人拿到空方案，任务“完成”却什么都没产出）
            if answer.is_empty() && empty_rounds < 2 {
                empty_rounds += 1;
                log.note(&t!("模型只给了思考没给正文，提醒它写最终答案"), "error");
                msgs.push(json!({"role": "user", "content": "你上一条回复是空的：只有思考，没有正文。请把最终答案完整写出来（用户要的是正文），不要只给思考。"}));
                continue;
            }
            // 回答的时候用户又说了话：接着做，不急着交
            if !task.inbox.lock().is_empty() {
                continue;
            }
            if store {
                taskstore::save(&task, &msgs);
            }
            if answer.is_empty() {
                let last = task.last_say.lock().clone();
                return Ok(last);
            }
            return Ok(answer);
        };
        *task.last_say.lock() = m["content"].as_str().unwrap_or("").to_string();
        msgs.push(m);
        if store {
            taskstore::save(&task, &msgs);
        }
        let token = new_step(&task);
        let results = tokio::select! {
            r = run_calls(&task, &log, &calls, &env) => Some(r),
            _ = token.cancelled() => None,
        };
        let Some(results) = results else {
            if store {
                // 卡住时取消了这一步：做完的调用结果留着，只读的重新执行，开始了、没有结果的写操作记成说不准
                // （这时不算“重试这一步”：模型拿到说不准的结果接着往下走）
                let open = taskstore::open_steps(task.id);
                msgs.extend(taskstore::saved_results(&task, &calls));
                tasklog::end_open(&task, "error");
                log.note(&t!("这一步一直没有进展：做完的留着，没做完的重新处理"), "error");
                task.touch();
                let plan = taskstore::Resume { steps: open, why: "stall", rerun: true };
                if resume_tail(&task, &log, &mut msgs, plan, &env).await {
                    task.st.lock().stall_retried = false;
                }
                continue;
            }
            stalled(&task, &log, &mut msgs, mark);
            continue;
        };
        task.st.lock().stall_retried = false;
        let mut shots = vec![];
        for (call, (out, got)) in calls.iter().zip(results) {
            msgs.push(json!({"role": "tool", "tool_call_id": call["id"], "content": py::head(&out, 8000)}));
            shots.extend(got);
        }
        if let Some(s) = shots.last() {
            msgs.push(ctools::image_message(&s.png, s.caption.as_deref(), true));
        }
        // 同一 Worker 连续重发同一组调用 ≥2 次：注入纠错提醒把模型拉回下一步。
        // 实测 glm 这类模型在多步工具链里会“忘记”刚做成的第 1 步、重发同一个调用（工具结果明明就在上面）；
        // 治本靠纠错回流（IDE repairToolCall 的思路）：不注入时模型会一直循环到被死循环检测杀掉
        let who = ctools::CLAIM.try_with(|k| k.clone()).unwrap_or_default();
        let repeat = task.st.lock().loop_counts.get(&who).map(|(_, n)| *n).unwrap_or(0);
        if repeat >= 4 {
            // 单个研究员死循环：只让自己退出，不连坐整个 heavy 任务（别的研究员的成果还要汇总）
            log.note(&t!("连续重复同一个工具调用，这个研究员放弃本次"), "error");
            return Err(anyhow::anyhow!(t!("连续重复同一个工具调用")));
        }
        if repeat >= 2 {
            log.note(&t!("检测到重复调用第 {n} 次：提醒模型继续下一步", n = repeat), "error");
            msgs.push(json!({"role": "user", "content": "系统提醒：上面这组工具调用你已经连续提交过多次，结果就在上面的工具消息里。如果是重复调用就不要再提交：依据已有结果继续任务的下一步；只有当上一次的结果说明调用失败时才可以换方式重做一次。"}));
        }
    }
    log.note(&t!("步数用完了，根据已有信息写结果"), "done");
    take_inbox(&task, &log, &mut msgs);
    msgs.push(json!({"role": "user", "content": "步数用完了，请根据已有信息给出最终答案。"}));
    if let Some(d) = dialect::resolve(&model) {
        dialect::flatten_tool_history(&mut msgs, d);
    }
    let m = loop {
        match model_step(&task, &log, &client, &model, &msgs, None).await? {
            Some(m) => break m,
            None => {
                let n = msgs.len();
                stalled(&task, &log, &mut msgs, n);
            }
        }
    };
    let answer = m["content"].as_str().unwrap_or("").trim().to_string();
    msgs.push(m);
    if store {
        taskstore::save(&task, &msgs);
    }
    // 只有思考没有正文：退回最后一次过程说明，绝不把空答案当结果交出去
    if answer.is_empty() {
        let last = task.last_say.lock().clone();
        return Ok(if last.trim().is_empty() { t!("任务跑完了，但没有产出正文（模型只给了思考）。可以把任务再发一次，或换个模型试试。").to_string() } else { last });
    }
    Ok(answer)
}

/// 存下的过程末尾那一轮 tool_calls 还没全部拿到结果（服务重启后恢复、卡住时取消了这一步、重试和接着做，三条路共用）。
/// 已有结果的照旧；没开始的、在等确认的、只读的：plan.rerun 时重新执行，不然给一句“没有执行 / 没做完”让模型重新决定；
/// 开始了、没有结果的写操作不重做，结果写成“不知道有没有做成”，记进任务的 doubts（存数据库），之后再调同一个工具时一律先问。
/// 返回有没有记下说不准的写操作
async fn resume_tail(task: &Arc<Task>, log: &Log, msgs: &mut Vec<Value>, plan: taskstore::Resume, env: &Value) -> bool {
    let Some(ai) = msgs.iter().rposition(|m| m["role"] == "assistant") else { return false };
    let Some(calls) = msgs[ai]["tool_calls"].as_array().cloned().filter(|c| !c.is_empty()) else { return false };
    let mut have: HashMap<String, Value> = HashMap::new();
    for m in &msgs[ai + 1..] {
        if m["role"] == "tool" {
            have.insert(py::str_of(&m["tool_call_id"]), m.clone());
        }
    }
    if calls.iter().all(|c| have.contains_key(&py::str_of(&c["id"]))) && msgs.len() == ai + 1 + have.len() {
        return false; // 都有结果，原样
    }
    msgs.truncate(ai + 1);
    let mut steps = plan.steps;
    let mut rerun = vec![];
    let mut fixed: HashMap<String, String> = HashMap::new();
    let mut doubted = false;
    for c in &calls {
        let id = py::str_of(&c["id"]);
        if have.contains_key(&id) {
            continue;
        }
        let name = c["function"]["name"].as_str().unwrap_or("").to_string();
        let raw = c["function"]["arguments"].as_str().unwrap_or("").to_string();
        let detail = py::head(&raw, 2000);
        let step = steps.iter().position(|s| s.name == name && s.detail == detail).map(|i| steps.remove(i));
        let started = step.as_ref().filter(|s| s.status != "waiting");
        match started {
            Some(s) if !redo_safe(&name, c, env) => {
                let args = py::head(&raw, 1000);
                fixed.insert(id, taskstore::doubt_text(plan.why, &name, &args, s.ts));
                task.doubts.lock().push(taskstore::Doubt {
                    tool: name.clone(),
                    args,
                    started: s.ts,
                    settled: None,
                    noted: false,
                    why: plan.why.to_string(),
                });
                doubted = true;
                let note = match plan.why {
                    "stall" => t!("{tool} 这一步卡住超时被打断，说不准有没有做成：先让 Bot 查一下，要再做会先问你", tool = name),
                    "stopped" => t!("任务被停下时 {tool} 这一步正在执行，说不准有没有做成：先让 Bot 查一下，要再做会先问你", tool = name),
                    _ => t!("服务重启时 {tool} 这一步正在执行，说不准有没有做成：先让 Bot 查一下，要再做会先问你", tool = name),
                };
                log.note(&note, "done");
            }
            _ if plan.rerun => rerun.push(c.clone()),
            Some(_) => {
                fixed.insert(id, "这一步没有做完任务就停下了（只读的，没有影响）。还需要的话重新调用。".into());
            }
            None if step.is_some() => {
                fixed.insert(id, "这一步没有执行：任务停下时它还在等用户确认。还需要的话重新调用（会再请用户确认）。".into());
            }
            None => {
                fixed.insert(id, "这一步没有执行：任务停下时它还没开始。还需要的话重新调用。".into());
            }
        }
    }
    if doubted {
        taskstore::save_doubts(task); // 新记下的和之前没了结的并在一起存
    }
    let results = if rerun.is_empty() { vec![] } else { run_calls(task, log, &rerun, env).await };
    let mut shots = vec![];
    for (c, (out, got)) in rerun.iter().zip(results) {
        fixed.insert(py::str_of(&c["id"]), out);
        shots.extend(got);
    }
    for c in &calls {
        let id = py::str_of(&c["id"]);
        if let Some(m) = have.remove(&id) {
            msgs.push(m);
        } else {
            let out = fixed.remove(&id).unwrap_or_default();
            msgs.push(json!({"role": "tool", "tool_call_id": c["id"], "content": py::head(&out, 8000)}));
        }
    }
    if let Some(s) = shots.last() {
        msgs.push(ctools::image_message(&s.png, s.caption.as_deref(), true));
    }
    doubted
}

/// 是不是写操作（重做一遍会有后果的）：工具名和参数（任务过程里存的那份）。拿不准的算写操作
pub fn is_write(name: &str, raw: &str) -> bool {
    let env = json!({"scope": WORKER, "pages": true, "use_pc": config::get_bool("computer.enabled", true)});
    let call = json!({"function": {"name": name, "arguments": raw}});
    !redo_safe(name, &call, &env)
}

/// 重做一遍也没关系的调用：只读的（不用确认、能并行的：查询、读网页、读文件），和只是问用户的。
/// 电脑和浏览器的操作当写操作（它们能自己看屏幕、页面核对）；拿不准的一律当写操作
fn redo_safe(name: &str, call: &Value, env: &Value) -> bool {
    if ["ask_user", "ask_human", "ask_approval"].contains(&name) {
        return true;
    }
    if ctools::is_name(name) {
        return false;
    }
    // 应用的工具：只有判断为只读的（approvals::read_only）才标了能并行
    lane(call, env).is_some()
}

/// 这一步卡住了：丢掉做了一半的，从上一步重试
fn stalled(task: &Arc<Task>, log: &Log, msgs: &mut Vec<Value>, mark: usize) {
    msgs.truncate(mark);
    tasklog::end_open(task, "error");
    log.note(&t!("这一步一直没有进展，从上一步重试"), "error");
    task.touch();
}

/// Heavy 模式：N 个 Worker 独立并行解题，Reviewer 互审后汇总
pub async fn run_heavy(task: Arc<Task>) -> anyhow::Result<String> {
    let n = config::get_i64("heavy.workers", 3).max(1) as usize;
    let angles = ["从最直接的角度", "从反面/质疑的角度核查", "从数据和一手来源角度", "从实践/落地角度"];
    Log::new(&task, "").note(&t!("{n} 个研究员分头做，做完汇总", n = n), "done");
    let goal = format!("{}{}", task.goal, task.notes);
    let futs = (0..n).map(|i| {
        let task = task.clone();
        let g = format!("{goal}\n\n（你是第 {} 个独立研究员，请{}回答）", i + 1, angles[i % angles.len()]);
        async move { run_worker(task, g, format!("h{i}")).await }
    });
    let drafts = join_all(futs).await;
    let mut ok = vec![];
    for (i, d) in drafts.into_iter().enumerate() {
        match d {
            // 空草稿不参与汇总（只给思考没给正文的，当没产出）
            Ok(s) if s.trim().is_empty() => {
                Log::new(&task, &format!("h{i}")).note(&t!("这份草稿没有正文，跳过"), "error");
            }
            Ok(s) => ok.push(s),
            Err(e) => {
                Log::new(&task, &format!("h{i}")).note(&t!("出错：{error}", error = e.to_string()), "error");
            }
        }
    }
    if ok.is_empty() {
        return Ok(t!("任务跑完了，但没有产出正文（几个研究员都没给出答案）。可以把任务再发一次，或换个模型试试。").to_string());
    }
    let (client, model) = providers::client_for("reviewer")?;
    let joined = ok.iter().enumerate().map(|(i, d)| format!("=== 方案 {} ===\n{d}", i + 1)).collect::<Vec<_>>().join("\n\n");
    Log::new(&task, "").note(&t!("{n} 份草稿交给审稿人汇总", n = ok.len()), "done");
    let msgs = vec![
        json!({"role": "system", "content": format!("你是审稿人。比较几份独立答案，找出矛盾和错误，合成一份最可靠的最终答案，保留来源链接。{}", i18n::model_hint())}),
        json!({"role": "user", "content": format!("问题：{goal}\n\n{joined}")}),
    ];
    let m = reply(&task, &Log::new(&task, "review"), "reviewer", &client, &model, &msgs, None).await?;
    let answer = m["content"].as_str().unwrap_or("").trim().to_string();
    if answer.is_empty() {
        // 审稿人只给了思考没给正文：退回研究员原始答案，绝不交空结果
        Log::new(&task, "review").note(&t!("审稿人没有给出汇总，直接采用研究员的答案"), "error");
        return Ok(joined);
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 测试用 worker 环境：启用电脑工具
    fn env() -> Value {
        json!({"scope": WORKER, "pages": false, "use_pc": true})
    }

    #[test]
    fn unknown_tool_is_not_known_call() {
        let calls = vec![json!({"function": {"name": "mcp__filesystem_read", "arguments": "{}"}})];
        assert!(!calls_are_known(&calls, &env()), "幻觉工具名不能算已知调用");
    }

    #[test]
    fn computer_tool_is_known_call() {
        let calls = vec![json!({"function": {"name": "computer_shell", "arguments": "{}"}})];
        assert!(calls_are_known(&calls, &env()), "电脑工具在清单里，应算已知调用");
    }

    #[test]
    fn mixed_batch_with_unknown_name_is_unknown() {
        let calls = vec![
            json!({"function": {"name": "computer_shell", "arguments": "{}"}}),
            json!({"function": {"name": "read", "arguments": "{}"}}),
        ];
        assert!(!calls_are_known(&calls, &env()), "批次里混入未知工具即整批不计入死循环");
    }

    #[test]
    fn suggest_tools_matches_keyword_segments() {
        let names = vec![
            "search_memory".to_string(),
            "search_posts".to_string(),
            "use_skill".to_string(),
            "ide_delegate".to_string(),
        ];
        // memory__search：memory 段不中，search 段命中 search_memory / search_posts
        let got = suggest_tools("memory__search", &names);
        assert_eq!(got, vec!["search_memory".to_string(), "search_posts".to_string()]);
        // 整名后缀命中：deepwiki 前缀幻觉
        let got2 = suggest_tools("read_wiki_structure", &vec!["deepwiki__read_wiki_structure".to_string()]);
        assert_eq!(got2, vec!["deepwiki__read_wiki_structure".to_string()]);
        // 完全无关：空建议
        assert!(suggest_tools("zzz", &names).is_empty());
    }
}
