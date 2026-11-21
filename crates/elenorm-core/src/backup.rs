use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Cursor, Write};
use wasm_bindgen::prelude::*;
use zip::write::FileOptions;
use zip::ZipWriter;

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct BackupEntry {
    pub name: String,
    pub content: String,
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

        for entry in entries {
            zip.start_file(&entry.name, options)
                .map_err(|e| JsValue::from_str(&format!("Failed to start file {}: {}", entry.name, e)))?;
            zip.write_all(entry.content.as_bytes())
                .map_err(|e| JsValue::from_str(&format!("Failed to write file {}: {}", entry.name, e)))?;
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
