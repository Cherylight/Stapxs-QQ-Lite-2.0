fn main() {
    println!("cargo:rerun-if-env-changed=APP_VERSION");
    tauri_build::build()
}
