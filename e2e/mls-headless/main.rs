//! B68.36 — the nightly testers' headless encrypted-chat device: talyvor-mobile's native/mls (B68.27), the phone's own
//! crate, behind its own way in (ffi.rs's Session), driven over stdin and stdout instead of Swift or Kotlin.
//!
//! One process is one device. Each line in is an operation's number from ffi::op and its arguments, each in hex, one
//! space apart; each line out is `ok` and the answer's byte strings the same way, or `err` and the crate's words.
//! src/mlsHeadless.ts writes the Cargo manifest that builds this against the run's talyvor-mobile checkout.

use std::io::{self, BufRead, Write};

use talyvor_mls::ffi::{decode, encode, Session};

fn unhex(s: &str) -> Result<Vec<u8>, String> {
    if s.len() % 2 != 0 {
        return Err("an argument is not hex".into());
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(|_| "an argument is not hex".to_string()))
        .collect()
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn answer(session: &Session, line: &str) -> Result<Vec<Vec<u8>>, String> {
    let mut parts = line.split(' ');
    let op: u32 = parts.next().unwrap_or("").parse().map_err(|_| "no operation".to_string())?;
    let args = parts.map(unhex).collect::<Result<Vec<_>, _>>()?;
    let out = session.call(op, &encode(&args)).map_err(|e| e.to_string())?;
    Ok(decode(&out).map_err(|e| e.to_string())?.into_iter().map(<[u8]>::to_vec).collect())
}

fn main() {
    let session = Session::default();
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let reply = match answer(&session, line.trim_end()) {
            Ok(items) => items.iter().fold(String::from("ok"), |s, b| s + " " + &hex(b)),
            Err(e) => format!("err {}", e.replace('\n', " ")),
        };
        if writeln!(out, "{reply}").and_then(|()| out.flush()).is_err() {
            break;
        }
    }
}
