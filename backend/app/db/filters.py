"""PostgREST filters several hubs share."""

from __future__ import annotations


def subject_group(subject_id: str) -> str:
    """One subject's rows and the rows in no subject, as an `or` group."""
    return f"(subject_id.eq.{subject_id},subject_id.is.null)"


def subject(subject_id: str | None, *, unfiled: bool = False) -> dict[str, str]:
    """One subject's rows; with `unfiled`, also the rows in no subject. A hub shows its subject together with what was
    never put in one (a quick note, an experiment from All labs, a card written without a subject), so nothing the
    student made goes out of reach. A subject's own workspace asks without `unfiled`."""
    if not subject_id:
        return {}
    return {"or": subject_group(subject_id)} if unfiled else {"subject_id": f"eq.{subject_id}"}
