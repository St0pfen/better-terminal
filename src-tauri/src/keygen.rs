use std::path::Path;

use russh::keys::ssh_key::LineEnding;
use russh::keys::{Algorithm, PrivateKey};
use serde::{Deserialize, Serialize};

use crate::known_hosts;
use crate::profiles;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct GeneratedKey {
    pub public_key_line: String,
    pub fingerprint: String,
    pub algorithm: String,
}

pub struct KeyMaterial {
    pub private_key_openssh: String,
    pub generated: GeneratedKey,
}

/// Generate a new ed25519 key pair. `profile_name` ends up in the public key
/// comment (`better-terminal@<profile name>`).
pub fn generate(profile_name: &str) -> Result<KeyMaterial, String> {
    let mut rng = rand10::rng();
    let key = PrivateKey::random(&mut rng, Algorithm::Ed25519)
        .map_err(|e| format!("failed to generate key: {e}"))?;

    let name = profile_name.trim();
    let comment_name = if name.is_empty() { "profile" } else { name };

    let mut public = key.public_key().clone();
    public.set_comment(format!("better-terminal@{comment_name}"));
    let public_key_line = public
        .to_openssh()
        .map_err(|e| format!("failed to encode public key: {e}"))?;
    let blob = public
        .to_bytes()
        .map_err(|e| format!("failed to encode public key: {e}"))?;
    let fingerprint = known_hosts::fingerprint(&blob);
    let algorithm = public.algorithm().as_str().to_string();

    let private_key_openssh = key
        .to_openssh(LineEnding::LF)
        .map_err(|e| format!("failed to encode private key: {e}"))?
        .to_string();

    Ok(KeyMaterial {
        private_key_openssh,
        generated: GeneratedKey {
            public_key_line,
            fingerprint,
            algorithm,
        },
    })
}

/// Generate a key for an existing profile, store it in `keys/<id>.key` via
/// `profiles::save` (0600) and switch the profile to key auth.
pub fn generate_for_profile(dir: &Path, id: &str) -> Result<GeneratedKey, String> {
    let mut profile = profiles::get(dir, id)?;
    let material = generate(&profile.name)?;
    profile.key_text = material.private_key_openssh;
    profile.auth = "key".into();
    profile.has_key = true;
    profiles::save(dir, profile)?;
    Ok(material.generated)
}
