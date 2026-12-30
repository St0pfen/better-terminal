/// Clean up a remote POSIX path: resolve `.` / `..`, collapse `//`,
/// keep a leading `/` for absolute paths.
pub fn normalize(path: &str) -> String {
    let absolute = path.starts_with('/');
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                if matches!(parts.last(), Some(last) if *last != "..") {
                    parts.pop();
                } else if !absolute {
                    parts.push("..");
                }
            }
            other => parts.push(other),
        }
    }
    if absolute {
        if parts.is_empty() {
            "/".to_string()
        } else {
            format!("/{}", parts.join("/"))
        }
    } else if parts.is_empty() {
        ".".to_string()
    } else {
        parts.join("/")
    }
}

pub fn parent_of(path: &str) -> String {
    let normalized = normalize(path);
    if normalized == "/" {
        return "/".to_string();
    }
    match normalized.rfind('/') {
        Some(0) => "/".to_string(),
        Some(idx) => normalized[..idx].to_string(),
        None => "/".to_string(),
    }
}

pub fn join(dir: &str, name: &str) -> String {
    let base = normalize(dir);
    let name = name.trim_matches('/');
    if base == "/" {
        format!("/{}", name)
    } else if base.is_empty() || base == "." {
        normalize(name)
    } else {
        normalize(&format!("{}/{}", base.trim_end_matches('/'), name))
    }
}
