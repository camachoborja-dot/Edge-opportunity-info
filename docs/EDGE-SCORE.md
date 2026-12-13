# EDGE Score v1.0

Purpose: transparent heuristic priority for reviewing a signal, not an estimate of returns, safety, availability, authenticity or probability of success. It is recomputed during publication of the Supabase snapshot. No paid API or ML service is used. Scores are not shown for demo records.

| Dimension | Maximum |
| --- | ---: |
| Source traceability | 30 |
| Recency of EDGE observation | 25 |
| Recency of original source | 15 |
| Actionability of available link | 15 |
| Field completeness | 15 |

Missing source dates receive zero origin points. A recent retrieval does not mean a recent original publication. Different source types have different actionability and evidence weights. These are product-design heuristics, not empirically calibrated weights.

Separate economicScore remains null until validated homogeneous comparables, final costs, market price, availability and other category-specific evidence exist. Risk and availability are explicitly not assessed/independently verified. Do not use scores as financial advice or rank economic attractiveness by this score.

Installed SQL: supabase/edge-score-v1.sql. Read-only score details appear in the sanitized public MVP snapshot. The score function is private and invoker-only, publisher remains server-only. UI adds score ordering and dimension details. Deployment to production is still pending browser verification.
