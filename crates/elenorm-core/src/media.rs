use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Serialize, Deserialize, Debug)]
pub struct ImageMetadataResult {
    pub valid: bool,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: usize,
    pub error: Option<String>,
}

#[wasm_bindgen]
pub fn rust_verify_image_buffer(bytes: &[u8]) -> String {
    let result = parse_image_header(bytes);
    serde_json::to_string(&result).unwrap_or_else(|_| {
        r#"{"valid":false,"mime_type":"","width":0,"height":0,"size_bytes":0,"error":"Serialization error"}"#.to_string()
    })
}

fn parse_image_header(bytes: &[u8]) -> ImageMetadataResult {
    let size_bytes = bytes.len();
    if size_bytes < 10 {
        return ImageMetadataResult {
            valid: false,
            mime_type: String::new(),
            width: 0,
            height: 0,
            size_bytes,
            error: Some("Buffer too small to contain valid image headers".to_string()),
        };
    }

    // 1. PNG check: 89 50 4E 47 0D 0A 1A 0A
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        if size_bytes >= 24 {
            let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
            let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
            return ImageMetadataResult {
                valid: true,
                mime_type: "image/png".to_string(),
                width,
                height,
                size_bytes,
                error: None,
            };
        }
    }

    // 2. GIF check: GIF87a or GIF89a
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        if size_bytes >= 10 {
            let width = u16::from_le_bytes([bytes[6], bytes[7]]) as u32;
            let height = u16::from_le_bytes([bytes[8], bytes[9]]) as u32;
            return ImageMetadataResult {
                valid: true,
                mime_type: "image/gif".to_string(),
                width,
                height,
                size_bytes,
                error: None,
            };
        }
    }

    // 3. WebP check: RIFF....WEBP
    if bytes.starts_with(b"RIFF") && size_bytes >= 30 && &bytes[8..12] == b"WEBP" {
        // VP8 (lossy)
        if &bytes[12..16] == b"VP8 " && size_bytes >= 30 {
            let width = (u16::from_le_bytes([bytes[26], bytes[27]]) & 0x3fff) as u32;
            let height = (u16::from_le_bytes([bytes[28], bytes[29]]) & 0x3fff) as u32;
            return ImageMetadataResult {
                valid: true,
                mime_type: "image/webp".to_string(),
                width,
                height,
                size_bytes,
                error: None,
            };
        }
        // VP8L (lossless)
        if &bytes[12..16] == b"VP8L" && size_bytes >= 25 {
            let b0 = bytes[21] as u32;
            let b1 = bytes[22] as u32;
            let b2 = bytes[23] as u32;
            let b3 = bytes[24] as u32;
            let width = 1 + (((b1 & 0x3F) << 8) | b0);
            let height = 1 + (((b3 & 0x0F) << 10) | (b2 << 2) | ((b1 & 0xC0) >> 6));
            return ImageMetadataResult {
                valid: true,
                mime_type: "image/webp".to_string(),
                width,
                height,
                size_bytes,
                error: None,
            };
        }
        // VP8X (extended)
        if &bytes[12..16] == b"VP8X" && size_bytes >= 30 {
            let width = 1 + (bytes[24] as u32 | ((bytes[25] as u32) << 8) | ((bytes[26] as u32) << 16));
            let height = 1 + (bytes[27] as u32 | ((bytes[28] as u32) << 8) | ((bytes[29] as u32) << 16));
            return ImageMetadataResult {
                valid: true,
                mime_type: "image/webp".to_string(),
                width,
                height,
                size_bytes,
                error: None,
            };
        }
        return ImageMetadataResult {
            valid: true,
            mime_type: "image/webp".to_string(),
            width: 0,
            height: 0,
            size_bytes,
            error: None,
        };
    }

    // 4. JPEG check: FF D8 FF
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        let mut idx = 2;
        while idx + 4 < size_bytes {
            if bytes[idx] != 0xFF {
                break;
            }
            let marker = bytes[idx + 1];
            idx += 2;
            // Markers with no payload
            if marker == 0xD8 || marker == 0xD9 || (marker >= 0xD0 && marker <= 0xD7) {
                continue;
            }
            if idx + 2 > size_bytes {
                break;
            }
            let length = u16::from_be_bytes([bytes[idx], bytes[idx + 1]]) as usize;
            // SOF0, SOF1, SOF2 markers
            if marker == 0xC0 || marker == 0xC1 || marker == 0xC2 {
                if idx + 7 <= size_bytes {
                    let height = u16::from_be_bytes([bytes[idx + 3], bytes[idx + 4]]) as u32;
                    let width = u16::from_be_bytes([bytes[idx + 5], bytes[idx + 6]]) as u32;
                    return ImageMetadataResult {
                        valid: true,
                        mime_type: "image/jpeg".to_string(),
                        width,
                        height,
                        size_bytes,
                        error: None,
                    };
                }
            }
            idx += length;
        }
        return ImageMetadataResult {
            valid: true,
            mime_type: "image/jpeg".to_string(),
            width: 0,
            height: 0,
            size_bytes,
            error: None,
        };
    }

    // 5. SVG check
    let prefix = String::from_utf8_lossy(&bytes[..std::cmp::min(1024, size_bytes)]).to_lowercase();
    if prefix.contains("<svg") {
        return ImageMetadataResult {
            valid: true,
            mime_type: "image/svg+xml".to_string(),
            width: 0,
            height: 0,
            size_bytes,
            error: None,
        };
    }

    ImageMetadataResult {
        valid: false,
        mime_type: "application/octet-stream".to_string(),
        width: 0,
        height: 0,
        size_bytes,
        error: Some("Unrecognized image signature".to_string()),
    }
}
