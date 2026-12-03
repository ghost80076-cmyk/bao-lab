# YoruBay Product — 夜灣產品指南

2026-12-03 · Consolidated developer context. This document summarizes existing product decisions and links to their owning contracts; it neither authorizes new feature work nor claims rollout status.

## Product purpose

夜灣 YoruBay is a Local-first, BYOK AI roleplaying, character interaction, immersive storytelling and dynamic world simulation platform. The experience should serve the story, character autonomy, creator freedom, continuity and player control rather than sell conversation counts as the product itself.

## Player experience

- Find a story, read its opening and start with as little setup as the selected service actually requires. Reuse valid settings and RP presets when appropriate; do not force registration, redundant credential entry or optional configuration.
- Existing stories, branches, memory, author-defined behavior and saved data must remain compatible. Preserve direct return/continue paths and player choice; keep expert tools accessible through progressive disclosure.
- Home/Explore find stories; Library continues them; the player center manages real account/preferences/services; the story phone is an in-world character interface with story/branch scope. Official communication remains distinct from fictional NPC activity.
- Creator tools should make creation understandable without removing existing advanced capabilities. Do not rename away important distinctions or expose engineering details as mandatory steps.
- Protect author HTML isolation, API-key boundaries, local storage, and model-request scope. A presentation change is not authorization to alter prompt assembly, save formats, model routing or data policy.

## Service and business boundaries

- Preserve free/local/BYOK usage and existing approved Lantern services. Players retain choice of their own models, services and optional storage paths.
- Lantern represents actual managed resource/model consumption with verifiable settlement; optional paid convenience and managed services may coexist with BYOK.
- Membership, storage options, quotas, fees and rollout are governed by explicit decisions and the [service/commercial roadmap](docs/yorubay-service-commercial-roadmap.md). Do not infer a finalized membership plan or unlimited resources. No new backend, data transfer, paid request or recurring cost follows from this summary.
- Preserve existing credential, privacy, billing and authorization contracts. Never send private story data, author settings or secrets to external design tools for convenience.

## Scope and evidence

The maintainer's approved original product text and subsequent explicit decisions govern. [AGENTS.md](AGENTS.md) defines delivery discipline: finish the agreed outcome, reuse existing owners, no scope expansion by assistant-authored plans, and stop when acceptance is met. The design guidance is [DESIGN.md](DESIGN.md).

Canonical references: [commercial and service architecture](docs/yorubay-service-commercial-roadmap.md), [YoruOS roadmap](docs/yoruos-platform-ecosystem-roadmap.md), [Player UI](docs/player-ui-v2.md), [Stage capability contract](docs/stage-capability-contract.md), [scope audit](docs/audits/yoruos-product-scope-2026-11-30.md), [regression contract](docs/pr-regression-contract.md). Read the relevant current contracts and source rather than treating this summary as a new roadmap.

For a scoped change record the player task, existing owner, acceptance conditions and unchanged boundaries. Distinguish source changes, CI, merge, deployment, live smoke, real provider and physical-device evidence. A design review or document update does not prove runtime behavior.
