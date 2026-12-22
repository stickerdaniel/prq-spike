# Prompt suite on the demo commit

One review of each of the 10 pull requests in `cases.json` with Comb at `777a62f`, compared with the 90 labels in `bot/evaluation/expected.json` of the same commit.

- **Rules:** `reviewer/test/fixtures/criteria.json`, the same wording as `bot/criteria.json`, which the CP2 suite used. Comb's own template has other wording and no `prompt_matches`.
- **Inputs:** title, description, base and head of each pull request, read from GitHub on 22 Dec 2026. The last commit and the last description edit of each are older than the CP2 suite run on 28 Nov.
- **Repeats:** a review runs again, at most once, only when it stops for a technical reason. A missing or rejected report and an exceeded request budget (`report_missing`, `report_invalid`, `budget_exceeded`) are results: the 9 points of that pull request count as disagreement. A pull request without a result after the repeat is named and its points stay out of the total. Every finished attempt stays in the artifact.
- **Limits:** the CP2 tool got a fixed context and Comb's agent reads the repository itself, so the two results compare two tools on the same labels. One run says nothing about stability.

A push to `suite/mock` uses a mock provider that passes every point. A push to `suite/live` calls the model.
