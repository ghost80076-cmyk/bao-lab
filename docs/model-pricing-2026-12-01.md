# December 2026 Gemini BYOK pricing maintenance

Checked 2026-11-30. Google Developer API Standard prices (USD per million tokens, including thinking in output):

| Model | Through Nov 30 input / output / cache read | From Dec 1 input / output / cache read |
| --- | --- | --- |
| Gemini 4 Argon | 2 / 10 / 0.10 | 4 / 20 / 0.20 |
| Gemini 4 Carbon | 2 / 10 / 0.10 | 4 / 20 / 0.20 |

The frontend presets use the upcoming standard price as a conservative planning estimate, with the effective date and promotional rate visible. OpenRouter displayed promotional rates at review time; the new Google standard price is a reference only, not a verified future OpenRouter tariff. Recheck actual provider pricing after the change. No model IDs, credentials, hosted routing, Worker allowlist, settlement, or wallet settings are changed.

## January 1 follow-up (separate reviewed rollout, not activated here)

Gemini 3.8 Flash official Standard rates move from 0.75 / 3.75 / 0.075 to 1.50 / 7.50 / 0.15 on 2027-01-01. Before activation, verify Google timing and OpenRouter provider rates, update registry, applicable Worker rates, OpenRouter ceilings and any rollout entries together, and run the existing coordinated model deployment dry-run and production audit. Do not raise live hosted rates early or assume a frontend merge changes AWS/Cloudflare. Verify real paid requests and fallback behavior separately. See docs/model-deployment-sync.md.

Sources:
- https://ai.google.dev/gemini-api/docs/pricing
- https://openrouter.ai/google/gemini-4-argon
- https://openrouter.ai/google/gemini-4-carbon
