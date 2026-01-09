fn main() {
    // Workaround for tauri-winres failing due to missing llvm-rc
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "windows" {
        // We set the environment variable to disable llvm-rc, which tauri-winres uses and fails if not found.
        // This forces tauri-winres to use the embedded linker instead.
        std::env::set_var("TAURI_NO_LLVM_RC", "1");
    }
    tauri_build::build();
}
