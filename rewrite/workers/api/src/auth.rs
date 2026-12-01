use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hmac::{Hmac, Mac};
use serde::Deserialize;
use sha2::Sha256;
use subtle::ConstantTimeEq;

type HmacSha256 = Hmac<Sha256>;

pub const API_TOKEN_ISSUER: &str = "cappyo-auth";
pub const API_TOKEN_AUDIENCE: &str = "cappyo-api";
const MIN_SIGNING_SECRET_LEN: usize = 32;
const MAX_CLOCK_SKEW_SECONDS: i64 = 30;
const MAX_ALLOWED_TOKEN_TTL_SECONDS: i64 = 600;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedIdentity {
    pub user_id: String,
    pub session_id: String,
    pub email: Option<String>,
    pub name: Option<String>,
    pub issued_at: i64,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthVerificationError {
    MissingToken,
    AuthNotConfigured,
    InvalidToken,
    ExpiredToken,
}

#[derive(Debug, Deserialize)]
struct JwtHeader {
    alg: String,
    typ: String,
}

#[derive(Debug, Deserialize)]
struct JwtClaims {
    iss: String,
    aud: String,
    sub: String,
    sid: String,
    iat: i64,
    exp: i64,
    email: Option<String>,
    name: Option<String>,
}

pub fn verify_bearer_token(
    authorization_header: Option<&str>,
    signing_secret: Option<&str>,
    now_unix_seconds: i64,
) -> Result<VerifiedIdentity, AuthVerificationError> {
    let raw_header = authorization_header.ok_or(AuthVerificationError::MissingToken)?;
    let token = raw_header
        .strip_prefix("Bearer ")
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or(AuthVerificationError::MissingToken)?;

    let secret = signing_secret
        .filter(|value| value.len() >= MIN_SIGNING_SECRET_LEN)
        .ok_or(AuthVerificationError::AuthNotConfigured)?;

    let mut parts = token.split('.');
    let (Some(header_b64), Some(payload_b64), Some(signature_b64), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(AuthVerificationError::InvalidToken);
    };

    if header_b64.is_empty() || payload_b64.is_empty() || signature_b64.is_empty() {
        return Err(AuthVerificationError::InvalidToken);
    }

    let header_bytes = URL_SAFE_NO_PAD
        .decode(header_b64)
        .map_err(|_| AuthVerificationError::InvalidToken)?;
    let header: JwtHeader =
        serde_json::from_slice(&header_bytes).map_err(|_| AuthVerificationError::InvalidToken)?;
    if header.alg != "HS256" || header.typ != "JWT" {
        return Err(AuthVerificationError::InvalidToken);
    }

    let provided_signature = URL_SAFE_NO_PAD
        .decode(signature_b64)
        .map_err(|_| AuthVerificationError::InvalidToken)?;

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| AuthVerificationError::AuthNotConfigured)?;
    mac.update(header_b64.as_bytes());
    mac.update(b".");
    mac.update(payload_b64.as_bytes());
    let expected_signature = mac.finalize().into_bytes();

    if provided_signature.len() != expected_signature.len()
        || !bool::from(provided_signature.ct_eq(expected_signature.as_slice()))
    {
        return Err(AuthVerificationError::InvalidToken);
    }

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64)
        .map_err(|_| AuthVerificationError::InvalidToken)?;
    let claims: JwtClaims =
        serde_json::from_slice(&payload_bytes).map_err(|_| AuthVerificationError::InvalidToken)?;

    if claims.iss != API_TOKEN_ISSUER || claims.aud != API_TOKEN_AUDIENCE {
        return Err(AuthVerificationError::InvalidToken);
    }
    if claims.sub.trim().is_empty() || claims.sid.trim().is_empty() {
        return Err(AuthVerificationError::InvalidToken);
    }
    if claims.exp <= claims.iat || claims.exp - claims.iat > MAX_ALLOWED_TOKEN_TTL_SECONDS {
        return Err(AuthVerificationError::InvalidToken);
    }
    if claims.iat > now_unix_seconds + MAX_CLOCK_SKEW_SECONDS {
        return Err(AuthVerificationError::InvalidToken);
    }
    if now_unix_seconds >= claims.exp {
        return Err(AuthVerificationError::ExpiredToken);
    }

    Ok(VerifiedIdentity {
        user_id: claims.sub,
        session_id: claims.sid,
        email: claims.email,
        name: claims.name,
        issued_at: claims.iat,
        expires_at: claims.exp,
    })
}

#[cfg(test)]
pub(crate) fn sign_test_token(header_json: &str, payload_json: &str, secret: &str) -> String {
    let header_b64 = URL_SAFE_NO_PAD.encode(header_json.as_bytes());
    let payload_b64 = URL_SAFE_NO_PAD.encode(payload_json.as_bytes());
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("valid hmac key");
    mac.update(header_b64.as_bytes());
    mac.update(b".");
    mac.update(payload_b64.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    format!("{header_b64}.{payload_b64}.{sig_b64}")
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_SECRET: &str = "unit-test-signing-secret-with-at-least-32-chars";
    const NOW: i64 = 1_796_120_000;

    fn valid_token(iat: i64, exp: i64) -> String {
        let payload = serde_json::json!({
            "iss": API_TOKEN_ISSUER,
            "aud": API_TOKEN_AUDIENCE,
            "sub": "user-001",
            "sid": "session-001",
            "iat": iat,
            "exp": exp,
            "email": "ana@example.com",
            "name": "Ana Silva"
        })
        .to_string();
        sign_test_token(r#"{"alg":"HS256","typ":"JWT"}"#, &payload, TEST_SECRET)
    }

    #[test]
    fn accepts_valid_signed_token_before_expiry() {
        let token = valid_token(NOW, NOW + 300);
        let header = format!("Bearer {token}");
        let verified = verify_bearer_token(Some(&header), Some(TEST_SECRET), NOW + 299)
            .expect("token should verify");
        assert_eq!(verified.user_id, "user-001");
        assert_eq!(verified.session_id, "session-001");
        assert_eq!(verified.email.as_deref(), Some("ana@example.com"));
        assert_eq!(verified.name.as_deref(), Some("Ana Silva"));
    }

    #[test]
    fn rejects_expired_token_at_exact_boundary() {
        let token = valid_token(NOW, NOW + 300);
        let header = format!("Bearer {token}");
        assert_eq!(
            verify_bearer_token(Some(&header), Some(TEST_SECRET), NOW + 300),
            Err(AuthVerificationError::ExpiredToken)
        );
    }

    #[test]
    fn rejects_wrong_secret_tampered_payload_wrong_claims_and_alg_none() {
        let token = valid_token(NOW, NOW + 300);
        let header = format!("Bearer {token}");
        assert_eq!(
            verify_bearer_token(
                Some(&header),
                Some("different-secret-that-is-also-at-least-32-chars"),
                NOW + 10
            ),
            Err(AuthVerificationError::InvalidToken)
        );

        let alg_none = sign_test_token(
            r#"{"alg":"none","typ":"JWT"}"#,
            &serde_json::json!({
                "iss": API_TOKEN_ISSUER,
                "aud": API_TOKEN_AUDIENCE,
                "sub": "user-001",
                "sid": "session-001",
                "iat": NOW,
                "exp": NOW + 300
            })
            .to_string(),
            TEST_SECRET,
        );
        assert_eq!(
            verify_bearer_token(
                Some(&format!("Bearer {alg_none}")),
                Some(TEST_SECRET),
                NOW + 10
            ),
            Err(AuthVerificationError::InvalidToken)
        );

        let wrong_aud = sign_test_token(
            r#"{"alg":"HS256","typ":"JWT"}"#,
            &serde_json::json!({
                "iss": API_TOKEN_ISSUER,
                "aud": "other-service",
                "sub": "user-001",
                "sid": "session-001",
                "iat": NOW,
                "exp": NOW + 300
            })
            .to_string(),
            TEST_SECRET,
        );
        assert_eq!(
            verify_bearer_token(
                Some(&format!("Bearer {wrong_aud}")),
                Some(TEST_SECRET),
                NOW + 10
            ),
            Err(AuthVerificationError::InvalidToken)
        );

        let excessive_ttl = valid_token(NOW, NOW + 3600);
        assert_eq!(
            verify_bearer_token(
                Some(&format!("Bearer {excessive_ttl}")),
                Some(TEST_SECRET),
                NOW + 10
            ),
            Err(AuthVerificationError::InvalidToken)
        );
    }

    #[test]
    fn rejects_missing_header_or_unconfigured_secret() {
        assert_eq!(
            verify_bearer_token(None, Some(TEST_SECRET), NOW),
            Err(AuthVerificationError::MissingToken)
        );
        let token = valid_token(NOW, NOW + 300);
        assert_eq!(
            verify_bearer_token(Some(&format!("Bearer {token}")), None, NOW),
            Err(AuthVerificationError::AuthNotConfigured)
        );
    }
}
