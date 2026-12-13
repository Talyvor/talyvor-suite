//! B68.56's test harness: the phone's build of native/mls (the same crate, compiled for this computer rather than to
//! WebAssembly), driven over stdin and stdout so interop.test.mjs can make it talk to the browser's build.
//!
//! A request is the operation (4 bytes), the encoded list's length (4 bytes) and the list; the answer is 1 byte (1 for
//! done, 0 for refused), a length (4 bytes) and the encoded list or the refusal's words. All big-endian.

use std::io::{Read, Write};

use talyvor_mls::ffi::Session;

fn read_u32(r: &mut impl Read) -> Option<u32> {
    let mut b = [0u8; 4];
    r.read_exact(&mut b).ok()?;
    Some(u32::from_be_bytes(b))
}

fn main() {
    let session = Session::default();
    let mut stdin = std::io::stdin().lock();
    let mut stdout = std::io::stdout().lock();
    while let (Some(op), Some(len)) = (read_u32(&mut stdin), read_u32(&mut stdin)) {
        let mut input = vec![0u8; len as usize];
        if stdin.read_exact(&mut input).is_err() {
            return;
        }
        let (ok, out) = match session.call(op, &input) {
            Ok(out) => (1u8, out),
            Err(e) => (0u8, e.to_string().into_bytes()),
        };
        let _ = stdout.write_all(&[ok]);
        let _ = stdout.write_all(&(out.len() as u32).to_be_bytes());
        let _ = stdout.write_all(&out);
        let _ = stdout.flush();
    }
}
