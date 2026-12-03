use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

#[derive(Deserialize, Clone, Debug)]
pub struct SearchDocument {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub tags: String,
    #[serde(default)]
    pub body: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RankedHit {
    pub id: String,
    pub score: f64,
}

fn tokenize(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

fn levenshtein(a: &str, b: &str) -> usize {
    let a_chars: Vec<char> = a.chars().collect();
    let b_chars: Vec<char> = b.chars().collect();
    let n = a_chars.len();
    let m = b_chars.len();
    if n == 0 {
        return m;
    }
    if m == 0 {
        return n;
    }
    let mut prev: Vec<usize> = (0..=m).collect();
    let mut curr = vec![0; m + 1];
    for i in 1..=n {
        curr[0] = i;
        for j in 1..=m {
            let cost = if a_chars[i - 1] == b_chars[j - 1] { 0 } else { 1 };
            curr[j] = (prev[j] + 1).min(curr[j - 1] + 1).min(prev[j - 1] + cost);
        }
        prev.copy_from_slice(&curr);
    }
    prev[m]
}

fn score_token_match(q_tok: &str, d_tok: &str) -> f64 {
    if d_tok == q_tok {
        return 1.0;
    }
    if d_tok.starts_with(q_tok) {
        return 0.78;
    }
    if q_tok.len() >= 4 && d_tok.len() >= 4 && d_tok.contains(q_tok) {
        return 0.55;
    }
    if q_tok.len() >= 4 && (q_tok.len() as isize - d_tok.len() as isize).abs() <= 2 {
        let dist = levenshtein(q_tok, d_tok);
        let max_dist = if q_tok.len() >= 7 { 2 } else { 1 };
        if dist <= max_dist {
            return if dist == 1 { 0.45 } else { 0.25 };
        }
    }
    0.0
}

pub fn rank_documents_internal(query: &str, docs: &[SearchDocument]) -> Vec<RankedHit> {
    let q_tokens = tokenize(query);
    if q_tokens.is_empty() || docs.is_empty() {
        return Vec::new();
    }
    let q_lower = query.trim().to_lowercase();

    // Compute document frequencies across corpus for IDF weighting (BM25-inspired)
    let total_docs = docs.len() as f64;
    let mut doc_freq: HashMap<String, usize> = HashMap::new();
    let mut doc_tokens: Vec<(Vec<String>, Vec<String>, Vec<String>, Vec<String>)> =
        Vec::with_capacity(docs.len());

    let mut total_len = 0usize;
    for d in docs {
        let t_title = tokenize(&d.title);
        let t_cat = tokenize(&d.category);
        let t_tags = tokenize(&d.tags);
        let t_body = tokenize(&d.body);
        total_len += t_title.len() + t_cat.len() + t_tags.len() + t_body.len();

        for qt in &q_tokens {
            let matched = t_title
                .iter()
                .chain(t_cat.iter())
                .chain(t_tags.iter())
                .chain(t_body.iter())
                .any(|dt| score_token_match(qt, dt) > 0.0);
            if matched {
                *doc_freq.entry(qt.clone()).or_insert(0) += 1;
            }
        }
        doc_tokens.push((t_title, t_cat, t_tags, t_body));
    }

    let avg_len = (total_len as f64 / total_docs).max(1.0);
    let k1 = 1.2;
    let b = 0.75;

    let mut hits: Vec<RankedHit> = Vec::new();
    for (idx, d) in docs.iter().enumerate() {
        let (ref t_title, ref t_cat, ref t_tags, ref t_body) = doc_tokens[idx];
        let doc_len = (t_title.len() + t_cat.len() + t_tags.len() + t_body.len()).max(1) as f64;
        let mut score = 0.0;

        // Exact substring phrase boost on title
        if d.title.to_lowercase().contains(&q_lower) {
            score += 4.5;
        }

        for qt in &q_tokens {
            let df = *doc_freq.get(qt).unwrap_or(&0) as f64;
            let idf = ((total_docs - df + 0.5) / (df + 0.5) + 1.0).ln().max(0.1);

            let best_title = t_title
                .iter()
                .map(|dt| score_token_match(qt, dt))
                .fold(0.0_f64, f64::max);
            let best_cat = t_cat
                .iter()
                .map(|dt| score_token_match(qt, dt))
                .fold(0.0_f64, f64::max);
            let best_tags = t_tags
                .iter()
                .map(|dt| score_token_match(qt, dt))
                .fold(0.0_f64, f64::max);
            let best_body = t_body
                .iter()
                .map(|dt| score_token_match(qt, dt))
                .fold(0.0_f64, f64::max);

            // Field-weighted BM25 term score
            let tf = best_title * 3.0 + best_cat * 1.8 + best_tags * 1.6 + best_body * 1.0;
            if tf > 0.0 {
                let norm = tf * (k1 + 1.0) / (tf + k1 * (1.0 - b + b * (doc_len / avg_len)));
                score += idf * norm;
            }
        }

        if score > 0.0 {
            hits.push(RankedHit {
                id: d.id.clone(),
                score: (score * 1000.0).round() / 1000.0,
            });
        }
    }

    hits.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    hits
}

#[wasm_bindgen]
pub fn rust_rank_documents(query: &str, docs_json: &str) -> String {
    let docs: Vec<SearchDocument> = match serde_json::from_str(docs_json) {
        Ok(d) => d,
        Err(_) => return "[]".to_string(),
    };
    let hits = rank_documents_internal(query, &docs);
    serde_json::to_string(&hits).unwrap_or_else(|_| "[]".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranks_exact_and_typo_matches() {
        let docs = vec![
            SearchDocument {
                id: "1".into(),
                title: "Heavyweight Oversized Cotton Tee".into(),
                category: "T-Shirts".into(),
                tags: "black minimalist".into(),
                body: "240 GSM combed cotton".into(),
            },
            SearchDocument {
                id: "2".into(),
                title: "Classic Chino Trousers".into(),
                category: "Bottoms".into(),
                tags: "navy tailored".into(),
                body: "stretch twill".into(),
            },
        ];

        let exact = rank_documents_internal("oversized tee", &docs);
        assert_eq!(exact.len(), 1);
        assert_eq!(exact[0].id, "1");

        // Typo tolerance: "oversizd" should still match "Oversized"
        let typo = rank_documents_internal("oversizd", &docs);
        assert_eq!(typo.len(), 1);
        assert_eq!(typo[0].id, "1");
    }
}
