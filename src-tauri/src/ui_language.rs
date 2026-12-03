use std::path::Path;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum UiLanguage {
    #[default]
    En,
    Vi,
    Ko,
}

pub struct NativeCopy {
    pub exit_title: &'static str,
    pub exit_message: &'static str,
    pub cancel_button: &'static str,
    pub quit_button: &'static str,
}

impl UiLanguage {
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim() {
            "en" => Some(Self::En),
            "vi" => Some(Self::Vi),
            "ko" => Some(Self::Ko),
            _ => None,
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Vi => "vi",
            Self::Ko => "ko",
        }
    }

    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|value| Self::parse(&value))
            .unwrap_or_default()
    }

    pub fn copy(self) -> NativeCopy {
        match self {
            Self::En => NativeCopy {
                exit_title: "Exit application",
                exit_message: "Exit CLX? All running terminals will stop.",
                cancel_button: "Cancel",
                quit_button: "Exit",
            },
            Self::Vi => NativeCopy {
                exit_title: "Thoát ứng dụng",
                exit_message: "Thoát CLX? Các terminal đang chạy sẽ dừng.",
                cancel_button: "Hủy",
                quit_button: "Thoát",
            },
            Self::Ko => NativeCopy {
                exit_title: "앱 종료",
                exit_message: "CLX를 종료할까요? 실행 중인 모든 터미널이 중지됩니다.",
                cancel_button: "취소",
                quit_button: "종료",
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_supported_preferences() {
        for language in [UiLanguage::En, UiLanguage::Vi, UiLanguage::Ko] {
            assert_eq!(UiLanguage::parse(language.code()), Some(language));
        }
        assert_eq!(UiLanguage::parse(" \nvi\n"), Some(UiLanguage::Vi));
        for value in ["", "fr", "EN", "../../ko", "ko-KR"] {
            assert_eq!(UiLanguage::parse(value), None);
        }
    }

    #[test]
    fn every_native_surface_has_localized_copy() {
        let en = UiLanguage::En.copy();
        for language in [UiLanguage::Vi, UiLanguage::Ko] {
            let copy = language.copy();
            for (localized, english) in [
                (copy.exit_title, en.exit_title),
                (copy.exit_message, en.exit_message),
                (copy.cancel_button, en.cancel_button),
                (copy.quit_button, en.quit_button),
            ] {
                assert!(!localized.is_empty());
                assert_ne!(localized, english);
            }
        }
    }

    #[test]
    fn missing_native_preference_defaults_to_english() {
        assert_eq!(
            UiLanguage::load(Path::new("__clx_missing_locale_fixture__")),
            UiLanguage::En
        );
    }
}
