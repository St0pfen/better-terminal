pub const MAX_EDITABLE_BYTES: usize = 2 * 1024 * 1024;
const BINARY_SCAN_BYTES: usize = 8 * 1024;

/// Check whether remote bytes can be opened in the text editor.
pub fn check_editable(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() > MAX_EDITABLE_BYTES {
        return Err(format!(
            "file is too large to edit (max 2 MiB, got {} bytes)",
            bytes.len()
        ));
    }
    let scan = &bytes[..bytes.len().min(BINARY_SCAN_BYTES)];
    if scan.contains(&0) {
        return Err("binary file cannot be edited as text".into());
    }
    if std::str::from_utf8(bytes).is_err() {
        return Err("file is not valid UTF-8".into());
    }
    Ok(())
}
