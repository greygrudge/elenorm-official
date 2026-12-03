use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct MjmlRenderResult {
    ok: bool,
    html: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

pub fn render_mjml_internal(mjml_source: &str) -> Result<String, String> {
    let trimmed = mjml_source.trim();
    if trimmed.is_empty() {
        return Err("MJML source is empty".to_string());
    }
    let root = mrml::parse(trimmed).map_err(|e| format!("MJML parse error: {e}"))?;
    let opts = mrml::prelude::render::RenderOptions::default();
    root.render(&opts)
        .map_err(|e| format!("MJML render error: {e}"))
}

#[wasm_bindgen]
pub fn rust_render_mjml(mjml_source: &str) -> String {
    let res = match render_mjml_internal(mjml_source) {
        Ok(html) => MjmlRenderResult {
            ok: true,
            html,
            error: None,
        },
        Err(err) => MjmlRenderResult {
            ok: false,
            html: String::new(),
            error: Some(err),
        },
    };
    serde_json::to_string(&res).unwrap_or_else(|_| {
        r#"{"ok":false,"html":"","error":"Serialization failure"}"#.to_string()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_valid_mjml_document() {
        let mjml = r#"
        <mjml>
          <mj-body>
            <mj-section>
              <mj-column>
                <mj-text>ELENORM Order Confirmed</mj-text>
              </mj-column>
            </mj-section>
          </mj-body>
        </mjml>"#;
        let html = render_mjml_internal(mjml).expect("valid mjml should render");
        assert!(html.contains("ELENORM Order Confirmed"));
        assert!(html.contains("<!doctype html>") || html.contains("<html"));
    }

    #[test]
    fn rejects_invalid_mjml() {
        let res = render_mjml_internal("");
        assert!(res.is_err());
    }
}
