# Agent reviews

Public review documentation for the SAAF agent library. The complete historical registry and withdrawn analyses are retained privately; no Git history is rewritten. Historical review verdicts are not a fresh nine-standard assessment or a Plan/Do completion claim.

- **Machine-readable registry:** [`public/data/agent-reviews.json`](../public/data/agent-reviews.json) — the portal reads records with `verdict: "reviewed"` to drive both the agent-library **reviewed** badge and the leaderboard **Agent Builder** bonus.
- **Public analyses:** `reviews/agents/<repo>.md` contains only analyses of repositories verified public in the recorded snapshot. Cross-references to private assessments are omitted.
- **Private registry:** an optional deployment-managed JSON file outside this public checkout, selected by `SAAF_PRIVATE_AGENT_REVIEWS_FILE`, supplies the same existing metadata shape on the server. Never commit this file, private assessments or private repository names into new fixtures.
- **Publication allowlist:** `data/public-review-repositories.json` records the public names verified on 29 November 2026. Recheck visibility before later publication; the snapshot does not prove future visibility or quality.

## Verdicts

| Verdict | Meaning | Leaderboard effect |
|---|---|---|
| `reviewed` | Real, working agent that meets the quality bar (working code, clear interface, ideally tests + samples) | Reviewed bonus (+20 per repo, best 2) |
| `borderline` | Functional but thin — usually missing tests **and** samples | Base bonus only (+8) if it passes the code gate |
| `not-yet` | Stub / plan-only / no working code | No reviewed metadata; earns base bonus only if it clears the code gate |

## The bar (what "reviewed" requires)

A reviewed agent is a real, runnable agent — not a plan or README. It should have:

1. **Working code** with a clear runnable interface (CLI, Streamlit, Flask, FastAPI, …).
2. **Dependency manifest** (`requirements.txt` / `pyproject.toml` / `package.json` / …).
3. Ideally **unit tests** and **sample inputs/outputs**.

Earlier badge decisions sometimes accepted samples and an interface without tests. This is historical context and does not satisfy the current SAAF test standard.

## How to promote an agent

1. Review the actual implementation and retain revision-bound evidence privately. Confirm repository visibility and publication permission.
2. For a public repository, update only the minimal permitted registry fields and an appropriate public analysis. For a private repository, use the separately managed private registry, never `public/` or tracked review files.
3. Deploy through the existing release process and verify the authenticated library and leaderboard. If private provisioning is absent or invalid, private reviewed badges/bonuses are unavailable; do not substitute a positive verdict. This change does not provision a production file or verify a deployment.

## Private provisioning and verification

The file must have an absolute path resolving outside the checkout, including symlinks. Use a protected deployment-specific location; the loader is server-only and existing API session checks remain mandatory. Hosting that cannot provision an external runtime file needs a separately reviewed private-store adapter. Do not move the data back into Git to work around that limitation.

The private file is reread, so removal or an explicit non-reviewed record revokes the previously loaded verdict. If a configured private source is missing or invalid, all effective reviewed metadata is unavailable; an old overridden public positive is not restored. Duplicate repository identities within a source are invalid, including case variants. Effective lookup keys use lowercase GitHub repository identity. Derived library, claims and leaderboard caches bind to the exact review snapshot, so a subsequent request sees a changed or revoked source without waiting for the old cache TTL. Tests use only invented names and temporary files. Anonymous route tests verify rejection before loading repository or database data. This is not a test of production OAuth, per-repository permissions or a historical exposure assessment.

Review removals affect only the current tree. Previously published Git objects, deployed assets and caches require a separate exposure/retention review; a file deletion cannot erase copies already distributed.
