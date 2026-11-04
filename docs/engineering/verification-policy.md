# NEXORA — Engineering Verification & Quality Policy
**Document ID:** DOC-ENG-001  
**Status:** Approved  
**Milestone:** 02

---

## 1. Requirement Tracking & Traceability
Every Master Prompt introduces a discrete set of independently verifiable technical requirements. To guarantee rigorous engineering governance:
1. Every requirement is assigned a unique alphanumeric ID (e.g. `REQ-02-051`).
2. Every requirement must be explicitly registered before implementation begins.
3. Every requirement must be accounted for in the post-implementation audit report with an unambiguous status.

---

## 2. Approved Status Definitions

| Status | Exact Definition |
|---|---|
| **PASS** | Acceptance criteria met with direct supporting evidence (command output, exit code 0, positive assertion). |
| **FAIL** | A tested requirement did not meet its acceptance criteria or threw an unhandled error. |
| **BLOCKED** | Verification could not be executed because of an external dependency or access issue. |
| **NOT RUN** | Required verification was not executed during this milestone. |
| **NOT VERIFIED** | A claim exists but direct verifiable evidence is unavailable. |
| **PARTIAL** | Only part of the requirement was verified; remainder remains pending. |
| **NOT APPLICABLE** | The check does not apply to the current development stage. |

**Integrity Rule:** Never report `PASS` for an untested, partially tested, or mocked requirement. Never replace an incomplete execution with an optimistic completion summary.

---

## 3. Evidence Standards

For every requirement marked `PASS`, the final report must provide:
- Requirement ID and description.
- Exact verification method (CLI command, test suite, or runtime probe).
- Observable execution output (stdout/stderr or response body).
- Process exit code.
- Known limitations or boundaries of the test.

---

## 4. Mocks vs. Real Full-Stack Integration
- **Mock Separation:** Unit tests utilizing mocks or stubs (e.g. mocking an API call with Vitest) are valid for testing local component rendering and error handling.
- **Integration Rule:** A passing mocked test **DOES NOT** prove that the real integration works. Real integration requires live network communication between the frontend client and the running backend server.

---

## 5. Git Checkpoint & Safety Policy
- **No Agent Commits:** Automated coding assistants are strictly forbidden from executing `git commit`, `git push`, `git reset`, or Git history rewrites.
- **Manual Staging:** At the conclusion of each Master Prompt, the assistant presents a complete `git status` file-change inventory. The human developer reviews the changes and commits manually.

