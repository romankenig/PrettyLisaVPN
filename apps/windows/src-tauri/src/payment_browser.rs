use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

// Exact host allowlist is configured at build time when a provider is selected.
// No shell, command interpolation, custom URI schemes, or payment URLs in logs.
#[tauri::command]
pub fn open_payment_url(url: String) -> Result<(), &'static str> {
    let parsed = url::Url::parse(&url).map_err(|_| "PAYMENT_URL_NOT_ALLOWED")?;
    let allowed = option_env!("VITE_PAYMENT_ALLOWED_HOSTS").unwrap_or("");
    let permitted = allowed
        .split(',')
        .any(|host| !host.trim().is_empty() && Some(host.trim()) == parsed.host_str());
    let portal = parsed.host_str() == Some(env!("PRETTYLISA_WEBSITE_HOST"))
        && parsed.path() == "/account/"
        && parsed.query().is_none()
        && (parsed.fragment().is_some_and(valid_public_context)
            || parsed.fragment().is_none()
            || parsed.fragment().is_some_and(valid_handoff));
    if url.len() > 2048
        || parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || (parsed.fragment().is_some() && !portal)
        || parsed.port_or_known_default() != Some(443)
        || (!permitted && !portal)
    {
        return Err("PAYMENT_URL_NOT_ALLOWED");
    }
    open_browser(parsed.as_str())
}

pub(super) fn open_browser(url: &str) -> Result<(), &'static str> {
    let wide: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();
    let verb: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            wide.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("PAYMENT_BROWSER_UNAVAILABLE");
    }
    Ok(())
}

fn valid_handoff(value: &str) -> bool {
    let value = value.strip_suffix("&action=cancel").unwrap_or(value);
    value.strip_prefix("handoff=").is_some_and(|token| {
        token.len() == 43
            && token
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    })
}

fn valid_public_context(value: &str) -> bool {
    let mut parts = value.split('&');
    let language = parts.next().and_then(|part| part.strip_prefix("language="));
    if !matches!(language, Some("ru" | "en" | "de" | "fr" | "es" | "zh")) {
        return false;
    }
    match parts.next() {
        None => true,
        Some(country) => {
            country
                .strip_prefix("initial_country=")
                .is_some_and(|code| code.len() == 2 && code.bytes().all(|c| c.is_ascii_uppercase()))
                && parts.next().is_none()
        }
    }
}

#[cfg(test)]
mod checkout_tests {
    use super::{valid_handoff, valid_public_context};
    #[test]
    fn handoff_allows_only_optional_cancel_intent() {
        let handoff = format!("handoff={}", "a".repeat(43));
        assert!(valid_handoff(&handoff));
        assert!(valid_handoff(&format!("{handoff}&action=cancel")));
        for suffix in [
            "&action=buy",
            "&action=cancel&next=x",
            "&action=cancel&action=cancel",
        ] {
            assert!(!valid_handoff(&format!("{handoff}{suffix}")));
        }
        assert!(!valid_handoff("handoff=short&action=cancel"));
    }
    #[test]
    fn public_context_never_accepts_redirects_or_tokens() {
        assert!(valid_public_context("language=en&initial_country=RU"));
        assert!(valid_public_context("language=ru"));
        for value in [
            "language=xx",
            "language=ru&next=https://evil.test",
            "language=en&initial_country=RU&token=x",
            "language=en&initial_country=ru",
        ] {
            assert!(!valid_public_context(value));
        }
    }
}
