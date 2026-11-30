# Gemini 3.8 Flash 2027 pricing cutover

Google Standard: USD per million tokens. Through 2026-12-31: input 0.75, output 3.75, cache read 0.075. From 2027-01-01: 1.50, 7.50, 0.15. Source: https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash

The platform uses 2027-01-01 00:00 UTC (08:00 Taiwan) as a provisional deterministic cutoff; verify provider billing timezone before deployment. OpenRouter's actual rates are not guaranteed by Google; the post-cutoff values are a reference and maximum approved prompt/completion ceiling. Actual reported provider costs remain authoritative. No wallet balances, model IDs, bindings, or existing routes are migrated.

The Worker applies the scheduled rates when resolving exactly the reviewed promotional binding rates; later manually reviewed rates are not overwritten. The raw deployment inventory remains the promotional binding snapshot, not the date-resolved runtime tariff. Reservation, routing guard and settlement share a per-request pricing snapshot. Legacy token-credit billing is unchanged. Frontend BYOK preset reference resolves at access time; previously saved custom estimates are not overwritten. Existing page tabs may need a refresh after deployment. Explicit cache storage charges are not included in the existing token-only pricing calculation.

Before deploying: review boundary tests, confirm active cost-mode routing, validate AWS relay forwards the guard, verify both direct and OR paid calls and production code parity. After the boundary: verify provider rates and actual settlement, then retire the transitional override in a separate reviewed routine maintenance change (not an automatic binding write).
