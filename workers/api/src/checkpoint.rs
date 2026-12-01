use sha2::{Digest, Sha256};

use crate::domain::{CheckpointSubmitRequest, MAX_ID_LENGTH};

pub const FIRST_COMPLETION_XP_POINTS: i64 = 25;
const MAX_ANSWER_LENGTH: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveCheckpointRule {
    pub course_id: &'static str,
    pub lesson_id: &'static str,
    pub lesson_version: i64,
    pub exercise_id: &'static str,
    pub exercise_version: i64,
    pub correct_option_id: &'static str,
    pub xp_points: i64,
    pub explanation: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CheckpointLookup {
    Active(ActiveCheckpointRule),
    Retired { current_version: i64 },
    NotFound,
}

#[must_use]
pub fn lookup_checkpoint_rule(
    course_id: &str,
    lesson_id: &str,
    exercise_id: &str,
    exercise_version: i64,
) -> CheckpointLookup {
    if course_id == "javascript"
        && lesson_id == "js-fundamentos-01"
        && exercise_id == "js-fundamentos-01-checkpoint"
    {
        return match exercise_version {
            2 => CheckpointLookup::Active(ActiveCheckpointRule {
                course_id: "javascript",
                lesson_id: "js-fundamentos-01",
                lesson_version: 1,
                exercise_id: "js-fundamentos-01-checkpoint",
                exercise_version: 2,
                correct_option_id: "b",
                xp_points: FIRST_COMPLETION_XP_POINTS,
                explanation: "limite permanece 10, inscritos passa de 4 para 7, e limite - inscritos resulta em 3.",
            }),
            1 => CheckpointLookup::Retired { current_version: 2 },
            _ => CheckpointLookup::NotFound,
        };
    }

    CheckpointLookup::NotFound
}

#[must_use]
pub fn first_completion_award_key(exercise_id: &str) -> String {
    format!("first:{exercise_id}")
}

#[must_use]
pub fn normalize_structured_answer(answer: &str) -> String {
    answer.trim().to_ascii_lowercase()
}

#[must_use]
pub fn compute_submission_payload_hash(req: &CheckpointSubmitRequest) -> String {
    let normalized = normalize_structured_answer(&req.answer);
    let canonical = serde_json::json!([
        "v1",
        req.course_id,
        req.lesson_id,
        req.exercise_id,
        req.exercise_version,
        normalized
    ])
    .to_string();

    let digest = Sha256::digest(canonical.as_bytes());
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

fn is_valid_id(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.len() <= MAX_ID_LENGTH && trimmed == value
}

pub fn validate_checkpoint_submit(req: &CheckpointSubmitRequest) -> Result<(), String> {
    if !is_valid_id(&req.submission_id) {
        return Err("Identificador de envio (submissionId) inválido.".to_string());
    }
    if !is_valid_id(&req.course_id)
        || !is_valid_id(&req.lesson_id)
        || !is_valid_id(&req.exercise_id)
    {
        return Err("Identificadores de curso, lição ou exercício inválidos.".to_string());
    }
    if req.exercise_version < 1 {
        return Err("Versão do exercício inválida.".to_string());
    }
    let answer = req.answer.trim();
    if answer.is_empty() || answer.len() > MAX_ANSWER_LENGTH {
        return Err("Informe uma resposta estruturada válida para o checkpoint.".to_string());
    }
    Ok(())
}

#[must_use]
pub fn grade_checkpoint_answer(rule: &ActiveCheckpointRule, answer: &str) -> (bool, String) {
    let normalized = normalize_structured_answer(answer);
    if normalized == rule.correct_option_id {
        (true, format!("Checkpoint verificado! {}", rule.explanation))
    } else {
        (
            false,
            "Ainda não é essa saída. Revise o valor de inscritos após a soma e subtraia de limite."
                .to_string(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_request(version: i64, answer: &str) -> CheckpointSubmitRequest {
        CheckpointSubmitRequest {
            submission_id: "sub-001".to_string(),
            course_id: "javascript".to_string(),
            lesson_id: "js-fundamentos-01".to_string(),
            exercise_id: "js-fundamentos-01-checkpoint".to_string(),
            exercise_version: version,
            answer: answer.to_string(),
        }
    }

    #[test]
    fn grades_active_version_and_marks_old_version_retired() {
        let active = lookup_checkpoint_rule(
            "javascript",
            "js-fundamentos-01",
            "js-fundamentos-01-checkpoint",
            2,
        );
        let CheckpointLookup::Active(rule) = active else {
            panic!("expected active checkpoint rule");
        };

        let (passed, ok_msg) = grade_checkpoint_answer(&rule, " B ");
        assert!(passed);
        assert!(ok_msg.contains("resulta em 3"));

        let (failed, fail_msg) = grade_checkpoint_answer(&rule, "a");
        assert!(!failed);
        assert!(!fail_msg.contains("resulta em 3"));

        let retired = lookup_checkpoint_rule(
            "javascript",
            "js-fundamentos-01",
            "js-fundamentos-01-checkpoint",
            1,
        );
        assert_eq!(retired, CheckpointLookup::Retired { current_version: 2 });
    }

    #[test]
    fn payload_hash_is_deterministic_and_sensitive_to_answer_or_version() {
        let h1 = compute_submission_payload_hash(&sample_request(2, "b"));
        let h2 = compute_submission_payload_hash(&sample_request(2, " B "));
        let h3 = compute_submission_payload_hash(&sample_request(2, "a"));
        let h4 = compute_submission_payload_hash(&sample_request(1, "b"));

        assert_eq!(h1, h2);
        assert_ne!(h1, h3);
        assert_ne!(h1, h4);
    }
}
