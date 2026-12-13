//! B68.56 — Talyvor Chat in the browser: the phone's MLS core (talyvor-mobile native/mls, B68.27) as WebAssembly.
//!
//! The browser reaches the crate exactly as the phone's native modules do: one call naming an operation
//! (`talyvor_mls::ffi::op`) with its arguments as one encoded list, answered with one encoded list. The saved state
//! leaves here only to be sealed under the browser's non-extractable key (keyVault.ts). Nothing here logs.

#[cfg(target_arch = "wasm32")]
mod web {
    use talyvor_mls::ffi::Session;
    use wasm_bindgen::prelude::*;

    /// One device. The page holds at most one.
    #[wasm_bindgen]
    pub struct MlsSession(Session);

    #[wasm_bindgen]
    impl MlsSession {
        #[wasm_bindgen(constructor)]
        pub fn new() -> MlsSession {
            MlsSession(Session::default())
        }

        /// Runs `op` over the encoded list `input`. A refusal throws only the crate's own words.
        pub fn call(&self, op: u32, input: &[u8]) -> Result<Vec<u8>, JsError> {
            self.0.call(op, input).map_err(|e| JsError::new(&e.to_string()))
        }
    }

    impl Default for MlsSession {
        fn default() -> Self {
            Self::new()
        }
    }
}
