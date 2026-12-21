// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if !senmusic_lib::ensure_single_instance() {
        return;
    }
    senmusic_lib::apply_startup_env();
    senmusic_lib::run()
}
