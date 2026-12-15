use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::io::{Cursor, Write};
use wasm_bindgen::prelude::*;
use zip::write::FileOptions;
use zip::ZipWriter;

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct BackupEntry {
    pub name: String,
    pub content: String,
}

const MAX_ZIP_ENTRY_LEN: usize = 240;

/// Sanitizes an untrusted backup entry path to prevent Zip Slip path traversal,
/// null-byte injection, absolute paths, and Windows drive prefixes.
pub fn sanitize_zip_entry_name(raw: &str) -> Result<String, String> {
    if raw.is_empty() || raw.len() > MAX_ZIP_ENTRY_LEN {
        return Err("Invalid archive entry name length".to_string());
    }
    if raw.chars().any(|c| c == '\0' || c.is_control()) {
        return Err("Archive entry name contains control characters".to_string());
    }

    let normalized = raw.replace('\\', "/");
    let stripped = normalized.trim_start_matches('/');
    if stripped.is_empty() {
        return Err("Archive entry name cannot be empty".to_string());
    }

    // Reject Windows drive prefixes (e.g. C:/foo or C:foo)
    let bytes = stripped.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err("Archive entry name cannot include a drive prefix".to_string());
    }

    let mut clean_segments = Vec::new();
    for seg in stripped.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(format!("Unsafe archive entry path segment: {}", raw));
        }
        clean_segments.push(seg);
    }

    Ok(clean_segments.join("/"))
}

#[wasm_bindgen]
pub fn rust_create_backup_archive(entries_json: &str) -> Result<Vec<u8>, JsValue> {
    let entries: Vec<BackupEntry> = serde_json::from_str(entries_json)
        .map_err(|e| JsValue::from_str(&format!("JSON parse error: {}", e)))?;

    let mut buffer = Vec::new();
    {
        let mut zip = ZipWriter::new(Cursor::new(&mut buffer));
        let options = FileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .unix_permissions(0o644);
        let mut seen_names = HashSet::with_capacity(entries.len());

        for entry in entries {
            let safe_name = sanitize_zip_entry_name(&entry.name)
                .map_err(|e| JsValue::from_str(&e))?;
            if !seen_names.insert(safe_name.clone()) {
                return Err(JsValue::from_str(&format!(
                    "Duplicate archive entry path: {}",
                    safe_name
                )));
            }
            zip.start_file(&safe_name, options)
                .map_err(|e| JsValue::from_str(&format!("Failed to start file {}: {}", safe_name, e)))?;
            zip.write_all(entry.content.as_bytes())
                .map_err(|e| JsValue::from_str(&format!("Failed to write file {}: {}", safe_name, e)))?;
        }

        zip.finish()
            .map_err(|e| JsValue::from_str(&format!("Failed to finalize zip archive: {}", e)))?;
    }

    Ok(buffer)
}

#[wasm_bindgen]
pub fn rust_compute_sha256(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    let hash = hasher.finalize();
    hash.iter().map(|b| format!("{:02x}", b)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_safe_nested_paths() {
        assert_eq!(
            sanitize_zip_entry_name("tables/products.json").unwrap(),
            "tables/products.json"
        );
        assert_eq!(
            sanitize_zip_entry_name("/manifest.json").unwrap(),
            "manifest.json"
        );
    }

    #[test]
    fn rejects_zip_slip_traversal_and_control_chars() {
        assert!(sanitize_zip_entry_name("../../etc/passwd").is_err());
        assert!(sanitize_zip_entry_name("..\\..\\secret.json").is_err());
        assert!(sanitize_zip_entry_name("tables/../users.json").is_err());
        assert!(sanitize_zip_entry_name("./hidden.json").is_err());
        assert!(sanitize_zip_entry_name("C:\\Windows\\system.ini").is_err());
        assert!(sanitize_zip_entry_name("a\0b.json").is_err());
        assert!(sanitize_zip_entry_name("").is_err());
    }

    #[test]
    fn archive_rejects_traversal_and_duplicates() {
        let dup_json = r#"[{"name":"a.json","content":"{}"},{"name":"/a.json","content":"{}"}]"#;
        let entries: Vec<BackupEntry> = serde_json::from_str(dup_json).unwrap();
        let mut seen = HashSet::new();
        let mut duplicate = false;
        for e in entries {
            let safe = sanitize_zip_entry_name(&e.name).unwrap();
            if !seen.insert(safe) {
                duplicate = true;
            }
        }
        assert!(duplicate);
    }
}
