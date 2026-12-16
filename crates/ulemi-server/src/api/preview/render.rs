//! Untrusted documents must never be opened outside the rendering sandbox.
use std::path::Path;

const FAILED: &str = "Preview unavailable";

pub(super) async fn prepare(dir: &Path, kind: &str) -> Result<u32, String> {
    #[cfg(target_os = "macos")]
    return mac::prepare(dir, kind).await.map_err(|_| FAILED.into());
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (dir, kind);
        Err(FAILED.into())
    }
}

pub(super) async fn page(dir: &Path, number: u32) -> Result<Vec<u8>, String> {
    #[cfg(target_os = "macos")]
    return mac::page(dir, number).await.map_err(|_| FAILED.into());
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (dir, number);
        Err(FAILED.into())
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::Path;
    use std::{
        io::{Error, Result},
        process::Stdio,
        time::Duration,
    };
    use tokio::{fs, io::AsyncReadExt, process::Command, time::timeout};

    const OFFICE: &str = "/Applications/LibreOffice.app/Contents/MacOS/soffice";
    const INFO: &str = "/opt/homebrew/bin/pdfinfo";
    const RASTER: &str = "/opt/homebrew/bin/pdftoppm";
    const LIMIT: u64 = 64 * 1024 * 1024;
    const EXEC: &str =
        r#"ulimit -c 0 && ulimit -f 65536 && ulimit -t 20 && exec /usr/bin/sandbox-exec "$@""#;
    const BASE: &str = r#"
(version 1)
(deny default)
(allow process-exec (literal (param "BIN")))
(allow file-read* (literal (param "BIN") (param "INPUT") "/" "/dev/null" "/dev/random" "/dev/urandom" "/dev/zero")
    (subpath (param "WORK")) (subpath "/System/Library") (subpath "/System/Volumes/Preboot/Cryptexes/OS") (subpath "/usr/lib") (subpath "/usr/share") (subpath "/Library/Fonts"))
(allow file-map-executable (literal (param "BIN")) (subpath "/System/Library") (subpath "/System/Volumes/Preboot/Cryptexes/OS") (subpath "/usr/lib"))
(allow file-write* (subpath (param "WORK")) (literal "/dev/null"))
(allow sysctl-read)
"#;
    // Impress binds a private Unix-domain socket in its working directory.
    // No outbound connections, IP sockets, forks or arbitrary helper programs.
    const IMPRESS: &str = r#"
(allow file-read* file-map-executable (subpath "/Applications/LibreOffice.app"))
(allow file-read-metadata (literal "/Applications" "/usr" "/Library" "/dev"))
(allow network-bind network-inbound (local unix-socket (subpath (param "WORK"))))
(allow mach-lookup (global-name "com.apple.windowserver.active") (global-name "com.apple.coreservices.launchservicesd"))
"#;
    const POPPLER: &str = r##"
(allow file-read* (regex #"^/opt/homebrew/opt/[^/]+$") (subpath "/opt/homebrew/etc/fonts")
    (regex #"^/opt/homebrew/Cellar/(fontconfig|poppler)/[^/]+/share/"))
(allow file-read* file-map-executable (regex #"^/opt/homebrew/(Cellar/[^/]+/[^/]+|opt/[^/]+)/lib/[^/]+\.dylib$"))
"##;
    const SECURITY: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting">
<prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
<prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop>
</item></oor:items>"#;

    fn failed() -> Error {
        Error::other(super::FAILED)
    }

    async fn run(
        work: &Path,
        input: &Path,
        program: &str,
        args: &[&str],
        limit: u64,
    ) -> Result<Vec<u8>> {
        let office = program == OFFICE;
        let bin = fs::canonicalize(program).await?;
        let mut policy = String::from(BASE);
        policy.push_str(if office { IMPRESS } else { POPPLER });
        // Apply per-file and CPU limits before replacing the shell with the
        // sandbox. Only positional arguments carry paths, never shell source.
        let mut command = Command::new("/bin/sh");
        command
            .env_clear()
            .current_dir(work)
            .env("HOME", work)
            .env("CFFIXED_USER_HOME", work)
            .env("TMPDIR", work)
            .env("LANG", "en_US.UTF-8")
            .env("PATH", "/usr/bin:/bin")
            .args(["-c", EXEC, "preview"]);
        if office {
            command
                .env("OSL_SOCKET_PATH", ".")
                .env("SAL_DISABLE_USERMIGRATION", "1")
                .env("SAL_USE_VCLPLUGIN", "svp")
                .env("SAL_DISABLE_OPENCL", "1")
                .env("SAL_DISABLESKIA", "1")
                .env("SAL_DISABLEGL", "1");
            // LibreOffice resolves the path to its own isolated installation.
            for (i, path) in work.ancestors().skip(1).enumerate() {
                policy.push_str(&format!(
                    "(allow file-read-metadata (literal (param \"D{i}\")))\n"
                ));
                command.arg("-D").arg(format!("D{i}={}", path.display()));
            }
        }
        for (name, value) in [("BIN", bin.as_path()), ("INPUT", input), ("WORK", work)] {
            command
                .arg("-D")
                .arg(format!("{name}={}", value.to_str().ok_or_else(failed)?));
        }
        let mut child = command
            .arg("-p")
            .arg(policy)
            .arg(bin)
            .args(args)
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;
        timeout(Duration::from_secs(if office { 24 } else { 8 }), async {
            let mut output = Vec::new();
            child
                .stdout
                .take()
                .ok_or_else(failed)?
                .take(limit + 1)
                .read_to_end(&mut output)
                .await?;
            if output.len() as u64 > limit || !child.wait().await?.success() {
                return Err(failed());
            }
            Ok(output)
        })
        .await
        .map_err(|_| failed())?
    }

    async fn regular(path: &Path, kind: &str) -> Result<()> {
        let info = fs::symlink_metadata(path).await?;
        if !info.is_file() || !(1..=LIMIT).contains(&info.len()) {
            return Err(failed());
        }
        // Do not let LibreOffice fall back to a text or HTML importer.
        let signature: &[u8] = match kind {
            "ppt" => b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1",
            "pptx" => b"PK\x03\x04",
            "pdf" => b"%PDF-",
            _ => return Err(failed()),
        };
        let mut head = [0; 8];
        fs::File::open(path).await?.read_exact(&mut head).await?;
        if !head.starts_with(signature) {
            return Err(failed());
        }
        Ok(())
    }

    pub(super) async fn prepare(dir: &Path, kind: &str) -> Result<u32> {
        let dir = fs::canonicalize(dir).await?;
        let source = dir.join("source");
        let pdf = dir.join("source.pdf");
        regular(&source, kind).await?;
        match kind {
            "pdf" => fs::rename(source, &pdf).await?,
            "ppt" | "pptx" => {
                let temp = tempfile::tempdir_in(&dir)?;
                let work = temp.path();
                let profile = work.join("profile");
                let user = profile.join("user");
                fs::create_dir_all(&user).await?;
                fs::write(user.join("registrymodifications.xcu"), SECURITY).await?;
                let url = reqwest::Url::from_directory_path(&profile).map_err(|_| failed())?;
                let file = format!("source.{kind}");
                let input = work.join(&file);
                fs::rename(source, &input).await?;
                run(
                    work,
                    &input,
                    OFFICE,
                    &[
                        &format!("-env:UserInstallation={url}"),
                        "--headless",
                        "--nologo",
                        "--norestore",
                        "--nodefault",
                        "--nolockcheck",
                        "--nofirststartwizard",
                        if kind == "ppt" {
                            "--infilter=MS PowerPoint 97"
                        } else {
                            "--infilter=Impress MS PowerPoint 2007 XML"
                        },
                        "--convert-to",
                        "pdf:impress_pdf_Export",
                        "--outdir",
                        ".",
                        &file,
                    ],
                    65536,
                )
                .await?;
                let result = work.join("source.pdf");
                regular(&result, "pdf").await?;
                fs::rename(result, &pdf).await?;
            }
            _ => return Err(failed()),
        }
        let temp = tempfile::tempdir_in(&dir)?;
        let output = run(
            temp.path(),
            &pdf,
            INFO,
            &[pdf.to_str().ok_or_else(failed)?],
            65536,
        )
        .await?;
        String::from_utf8_lossy(&output)
            .lines()
            .rev()
            .find_map(|line| line.strip_prefix("Pages:")?.trim().parse::<u32>().ok())
            .filter(|&n| n > 0)
            .ok_or_else(failed)
    }

    pub(super) async fn page(dir: &Path, number: u32) -> Result<Vec<u8>> {
        if number == 0 || number > i32::MAX as u32 {
            return Err(failed());
        }
        let dir = fs::canonicalize(dir).await?;
        let pdf = dir.join("source.pdf");
        regular(&pdf, "pdf").await?;
        let n = number.to_string();
        let temp = tempfile::tempdir_in(&dir)?;
        let data = run(
            temp.path(),
            &pdf,
            RASTER,
            &[
                "-jpeg",
                "-singlefile",
                "-scale-to",
                "1440",
                "-f",
                &n,
                "-l",
                &n,
                pdf.to_str().ok_or_else(failed)?,
            ],
            4 * 1024 * 1024,
        )
        .await?;
        if !data.starts_with(&[0xff, 0xd8]) || !data.ends_with(&[0xff, 0xd9]) {
            return Err(failed());
        }
        Ok(data)
    }
}
