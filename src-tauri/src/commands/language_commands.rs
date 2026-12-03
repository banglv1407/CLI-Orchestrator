use crate::ui_language::UiLanguage;
use std::{path::PathBuf, sync::Mutex};
use tauri::State;

pub struct NativeLanguageState {
    pub language: Mutex<UiLanguage>,
    pub preference_path: PathBuf,
}

#[tauri::command]
pub fn set_ui_language(
    language: String,
    state: State<'_, NativeLanguageState>,
) -> Result<(), String> {
    let language = UiLanguage::parse(&language).ok_or("Unsupported interface language")?;
    *state.language.lock().map_err(|error| error.to_string())? = language;
    std::fs::write(&state.preference_path, language.code()).map_err(|error| error.to_string())
}
