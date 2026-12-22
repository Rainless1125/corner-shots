mod geometry;
mod actions;
mod autostart;
mod backup;
mod cat;
mod catlogic;
mod clipboard;
mod cliplogic;
mod debuglog;
mod editor;
mod colorlogic;
mod colorpick;
mod ocrlogic;
mod ocrpick;
mod notelogic;
mod notes;
mod order;
mod palettes;
mod filelogic;
mod hot_corner;
mod hotkey;
mod library;
mod paths;
mod pin;
mod pinlogic;
mod platform;
mod popup;
mod rules;
mod scan;
mod settings;
mod shortcuts;
mod shortlogic;
mod tray;
mod trigger;
mod webview;

use std::sync::{Arc, Mutex};

pub fn run() {
    // WebView2 的使用者資料放在 exe 旁邊的 data/webview,不寫入 %APPDATA% / %LOCALAPPDATA%
    #[cfg(windows)]
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", paths::webview_dir());

    // Win10 可能沒有 WebView2:先提示再結束,而不是讓視窗建立失敗後無聲消失
    if !webview::ensure_installed() {
        return;
    }

    let loaded = settings::load();
    let config: hot_corner::SharedConfig = Arc::new(Mutex::new(loaded.hot_corner));

    let popup: popup::SharedPopup = Arc::new(popup::PopupState::default());
    popup.set_close_mode(loaded.popup.close_mode);
    let hotkey_settings = loaded.hotkey.clone();

    let library = library::Library::new(loaded.library);
    let clips = clipboard::ClipHistory::new(loaded.clipboard, loaded.pin_vars);
    let shortcut_store = shortcuts::ShortcutStore::load();
    let note_store = notes::NoteStore::load();
    let palette_store = palettes::PaletteStore::load();
    let cat_store = cat::CatStore::load();
    let editor_state = editor::EditorState::new();
    let pin_store = pin::PinStore::new();

    tauri::Builder::default()
        // 免安裝程式重複執行時,只把已在執行的那一份叫出來
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_popup(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(hotkey::plugin())
        .manage(hotkey::HotkeyState::new(hotkey_settings))
        .register_asynchronous_uri_scheme_protocol("thumb", |ctx, req, responder| {
            library::handle_thumb_request(ctx.app_handle(), req, responder);
        })
        .manage(config.clone())
        .manage(popup.clone())
        .manage(library.clone())
        .manage(clips.clone())
        .manage(shortcut_store)
        .manage(note_store)
        .manage(palette_store)
        .manage(cat_store.clone())
        .manage(editor_state)
        .manage(pin_store)
        .invoke_handler(tauri::generate_handler![
            popup::set_popup_hold,
            popup::hide_popup,
            popup::set_vibrancy,
            popup::set_popup_focusable,
            library::list_screenshots,
            actions::copy_image,
            actions::copy_path,
            actions::copy_text,
            colorpick::pick_screen_color,
            ocrpick::pick_screen_ocr,
            actions::start_drag,
            actions::start_drag_files,
            actions::reveal_shot,
            actions::open_shot,
            actions::trash_shot,
            actions::launch_screenshot,
            settings::get_settings,
            settings::save_settings,
            settings::set_autostart,
            settings::open_settings,
            settings::open_project_url,
            backup::export_backup,
            backup::import_backup,
            editor::open_image_editor,
            editor::get_editor_image,
            editor::copy_edited_image,
            editor::save_edited_image_to_screenshots,
            editor::save_edited_image_as,
            pin::pin_image,
            pin::pin_edited_image,
            pin::get_pin_image,
            pin::pin_start_drag,
            pin::resize_pin_window,
            pin::copy_pin_image,
            pin::open_pin_in_editor,
            pin::close_pin_window,
            pin::close_all_pin_windows,
            cat::get_cat,
            cat::pet_cat,
            cat::play_cat,
            cat::feed_cat,
            cat::update_cat_profile,
            cat::reload_cat,
            palettes::list_palettes,
            palettes::create_palette,
            palettes::rename_palette,
            palettes::delete_palette,
            palettes::add_palette_color,
            palettes::remove_palette_color,
            palettes::update_palette_color_name,
            shortcuts::list_shortcuts,
            shortcuts::add_shortcut,
            shortcuts::update_shortcut,
            shortcuts::remove_shortcut,
            shortcuts::reorder_shortcuts,
            shortcuts::move_shortcut_up,
            shortcuts::move_shortcut_down,
            shortcuts::open_shortcut,
            shortcuts::reveal_shortcut,
            shortcuts::copy_shortcut_target,
            notes::list_notes,
            notes::create_note,
            notes::update_note,
            notes::delete_note,
            notes::discard_note_if_blank,
            notes::reorder_notes,
            notes::copy_note,
            clipboard::list_clipboard,
            clipboard::copy_clip,
            clipboard::remove_clip,
            clipboard::clear_clips,
            clipboard::pin_clip,
            clipboard::unpin_clip,
            clipboard::add_pin,
            clipboard::update_pin,
            clipboard::reorder_pins,
            clipboard::save_clip_image_to_screenshots,
            clipboard::save_clip_image_as,
            clipboard::list_files,
            clipboard::copy_files,
            clipboard::remove_file_entry,
            clipboard::clear_files,
            clipboard::reveal_file_entry,
            clipboard::open_file_entry,
            hotkey::suspend_hotkey,
            hotkey::resume_hotkey
        ])
        .setup(move |app| {
            popup::setup_window(app.handle());
            autostart::refresh_path();
            tray::setup(app.handle())?;
            hotkey::init(app.handle());
            library::spawn_watcher(app.handle().clone(), library.clone());
            clipboard::spawn_watcher(app.handle().clone(), clips.clone());
            cat::spawn_ticker(app.handle().clone(), cat_store.clone());
            hot_corner::spawn(app.handle().clone(), config.clone(), popup.clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("啟動 corner-shots 失敗");
}
