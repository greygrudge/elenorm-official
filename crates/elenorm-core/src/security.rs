use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct RawSecurityEvent {
    pub ip_address: Option<String>,
    pub action: Option<String>,
    pub created_at: Option<String>,
    pub status: Option<String>,
    pub user_agent: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ThreatScore {
    pub ip_address: String,
    pub total_events: usize,
    pub failed_attempts: usize,
    pub risk_score: u32,
    pub threat_type: String,
    pub recommended_action: String,
    pub last_seen: Option<String>,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct SecurityAnalysisReport {
    pub total_events_analyzed: usize,
    pub distinct_ips: usize,
    pub high_risk_ips: usize,
    pub medium_risk_ips: usize,
    pub threats: Vec<ThreatScore>,
}

#[wasm_bindgen]
pub fn rust_analyze_security_events(events_json: &str) -> String {
    let events: Vec<RawSecurityEvent> = match serde_json::from_str(events_json) {
        Ok(ev) => ev,
        Err(e) => {
            return format!(
                r#"{{"total_events_analyzed":0,"distinct_ips":0,"high_risk_ips":0,"medium_risk_ips":0,"threats":[],"error":"{}"}}"#,
                e
            );
        }
    };

    let total_events = events.len();
    let mut ip_map: HashMap<String, (usize, usize, Option<String>)> = HashMap::new();

    for ev in &events {
        let ip = match &ev.ip_address {
            Some(i) if !i.trim().is_empty() => i.trim().to_string(),
            _ => continue,
        };

        let is_fail = match &ev.status {
            Some(s) => s.contains("fail") || s.contains("err") || s.contains("denied") || s.contains("401") || s.contains("403"),
            None => match &ev.action {
                Some(a) => a.contains("fail") || a.contains("denied") || a.contains("attack"),
                None => false,
            },
        };

        let entry = ip_map.entry(ip).or_insert((0, 0, None));
        entry.0 += 1;
        if is_fail {
            entry.1 += 1;
        }
        if ev.created_at.is_some() {
            entry.2 = ev.created_at.clone();
        }
    }

    let mut threats: Vec<ThreatScore> = Vec::with_capacity(ip_map.len());
    let mut high_risk_count = 0;
    let mut medium_risk_count = 0;

    for (ip, (total, fails, last_seen)) in ip_map {
        let fail_ratio = if total > 0 { fails as f64 / total as f64 } else { 0.0 };
        
        let mut score: u32 = 0;
        if fails >= 10 {
            score += 50;
        } else if fails >= 5 {
            score += 30;
        } else if fails >= 2 {
            score += 15;
        }

        if fail_ratio >= 0.8 && total >= 3 {
            score += 35;
        } else if fail_ratio >= 0.5 && total >= 3 {
            score += 20;
        }

        if total > 50 {
            score += 25;
        } else if total > 20 {
            score += 15;
        }

        if score > 100 {
            score = 100;
        }

        let (threat_type, recommended_action) = if score >= 75 {
            high_risk_count += 1;
            ("brute_force", "block")
        } else if score >= 40 {
            medium_risk_count += 1;
            ("rapid_probe", "challenge")
        } else if score >= 20 {
            ("suspicious", "monitor")
        } else {
            ("benign", "allow")
        };

        threats.push(ThreatScore {
            ip_address: ip,
            total_events: total,
            failed_attempts: fails,
            risk_score: score,
            threat_type: threat_type.to_string(),
            recommended_action: recommended_action.to_string(),
            last_seen,
        });
    }

    // Sort descending by risk score
    threats.sort_by(|a, b| b.risk_score.cmp(&a.risk_score));

    let report = SecurityAnalysisReport {
        total_events_analyzed: total_events,
        distinct_ips: threats.len(),
        high_risk_ips: high_risk_count,
        medium_risk_ips: medium_risk_count,
        threats,
    };

    serde_json::to_string(&report).unwrap_or_else(|_| r#"{"error":"Serialization failed"}"#.to_string())
}
