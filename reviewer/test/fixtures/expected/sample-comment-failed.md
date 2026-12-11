<!-- pr-bot-report -->
<!-- pr-bot-failed -->
> ⚠️ **The latest review failed.** See the [run log](https://example.invalid/run/1). The bot's previous comment is kept below.
<!-- /pr-bot-failed -->

## 🤖 PR review: 67/100 · Changes requested

Reviewed commit `0000000` · requested by `unknown`
Rules from commit `1111111`

| Part | Point | Result |
|---|---|:-:|
| **Problem** (1/3) | States what is wrong or missing | ✅ |
|  | Explains who is affected or why it matters | ❌ |
|  | Links the related issue | ❌ |
| **Summary** (2/3) | Section is filled in | ✅ |
|  | Describes what the change does | ✅ |
|  | Matches the diff, nothing major left out | ❌ |
| **Verification** (2/3) | Section is filled in | ✅ |
|  | Says how the change was checked | ✅ |
|  | Tests cover the changed behavior | ❌ |
|  | Before/after screenshots for changed rendered pages | ➖ |
| **Synthetic prompt** (2/2) | A quoted prompt is filled in | ✅ |
|  | Prompt matches what the PR does | ✅ |

### What to fix

**Problem**

- [ ] **Explains who is affected or why it matters:** Doesn't say who runs into this or when.
  - Suggested: Add one sentence on who hits it, for example users running two MCP clients at once.
- [ ] **Links the related issue:** No issue is linked.
  - Suggested: Link the issue this PR belongs to, for example `Closes #123`.

**Summary**

- [ ] **Matches the diff, nothing major left out:** The diff also changes the retry timeout in `browser.py`, which the Summary doesn't mention.
  - Suggested: Mention the timeout change, or move it into its own PR.

**Verification**

- [ ] **Tests cover the changed behavior:** The new `None` branch in `parse_profile()` has no test.
  - Suggested: Add a test for it in `tests/linkedin/test_person.py`.
---
<sub>This bot only advises. A maintainer decides whether to merge. After you push a fix, ask a maintainer to comment <code>/review</code> again.</sub>
