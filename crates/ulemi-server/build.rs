// Pack only our first-party mini apps. No registry or network at build time.
use std::{env, fs, path::PathBuf};

fn main() {
    let root = PathBuf::from("../../web/library");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut names: Vec<_> = fs::read_dir(root)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|n| ["js", "css", "html", "json"].contains(&n.rsplit('.').next().unwrap()))
        .collect();
    names.sort();
    let mut code = String::from("fn bundled(file:&str)->Option<&'static str>{match file{\n");
    for name in names {
        assert!(
            name.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        );
        code.push_str(&format!("{name:?} => Some(include_str!(concat!(env!(\"CARGO_MANIFEST_DIR\"),\"/../../web/library/{name}\"))),\n"));
    }
    code.push_str("_=>None}}\n");
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("library.rs"),
        code,
    )
    .unwrap();
}
