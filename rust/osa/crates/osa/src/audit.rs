//! 团队操作审计（R3.1 数据面）：内存环形缓冲，记录最近 50 条关键操作。
//!
//! - 记录点：审批处理（群直通/卡片/网页）、群审批策略变更、团队开关/工作区变更。
//! - 只在内存里，重启清空——审计是「最近发生了什么」的快速回看，不是合规存档（群消息流本身已有记录）。
//! - 前端胶囊悬浮「最近操作」页（前端部分另行实现）从这里取数据。

use parking_lot::Mutex;
use serde_json::{Value, json};
use std::sync::LazyLock;

/// 环形缓冲上限
pub const CAP: usize = 50;

static LOG: LazyLock<Mutex<Vec<Value>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// 记一条操作。actor 是人/成员的可读名（群直通传「群成员」），op 是动作短语，detail 是对象说明。
pub fn record(actor: &str, op: &str, detail: &str) {
    let mut log = LOG.lock();
    log.push(json!({
        "ts": crate::py::now(),
        "actor": actor,
        "op": op,
        "detail": detail,
    }));
    let n = log.len();
    if n > CAP {
        log.drain(..n - CAP);
    }
}

/// 最近的操作（新的在前）
pub fn recent() -> Vec<Value> {
    LOG.lock().iter().rev().cloned().collect()
}

/// 清空（测试用）
pub fn clear() {
    LOG.lock().clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn record_keeps_latest_and_caps_size() {
        clear();
        record("群成员", "允许", "#77001 run_code");
        record("群成员", "拒绝", "#77002 ide_delegate");
        let all = recent();
        assert_eq!(all.len(), 2);
        // 新的在前
        assert_eq!(all[0]["op"], "拒绝");
        assert_eq!(all[0]["actor"], "群成员");
        assert!(all[0]["detail"].as_str().unwrap().contains("#77002"));
        // 时间戳在
        assert!(all[0]["ts"].as_f64().unwrap() > 0.0);
        // 环形上限：塞 60 条只剩 50 条
        for i in 0..60 {
            record("u", "op", &format!("d{i}"));
        }
        let capped = recent();
        assert_eq!(capped.len(), CAP);
        // 最新一条是最后塞的
        assert_eq!(capped[0]["detail"], "d59");
    }
}
