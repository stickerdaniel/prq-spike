# Decisions Log

## 2026-09-24 — Initial code steward
**What:** Daniel Sticker (stickerdaniel) is the initial code steward for the team.\
**Why:** Volunteered for the first rotation.

## 2026-11-21 — GH action to activate bot review
**Why:** No backend required, easy to setup\
**Alternative rejected:** Host backend sever (python Fast API or some JS stuff)\
**Led by:** UG (UGisBusy)

## 2026-11-21 — Only allowed user can request bot review
**Why:** Prevent burning tokens from spamming reviews\
**Alternative rejected:** auto-review on every PR push, or letting anyone (including the pr author) trigger it\
**Led by:** UG (UGisBusy)

## 2026-11-21 — Store API key in the GH repo secret
**Why:** To make GH action able to access it, though this introduce some issues:
1. Everyone with write access can read it
2. Any PR code that runs in the same job could read and leak the key, so the job never runs PR code
3. Review bot users can still spam requests

**Alternative rejected:** avoid this if we're using backend sever approach\
**Led by:** UG (UGisBusy)

## 2026-11-26 — Finish the current prototype for CP2, sandbox after
**What:** We finish the review prototype from [#9](https://github.com/sohanksome/AI-in-the-loop-lab-3/pull/9) for CP2 and build the sandbox reviewer after CP2.\
**Why:** We liked the sandbox idea, because the current approach doesn't scale well. The prototype from [#9](https://github.com/sohanksome/AI-in-the-loop-lab-3/pull/9) already exists, and CP2 is due Sunday.\
**Alternative rejected:** Building the sandbox reviewer before CP2.\
**Led by:** Daniel proposed the sandbox, and all four of us decided in the meeting on 26 Nov.

## 2026-11-26 — CP2 code steward rotation 1 review status
**What:**
1. **C1** ([#9](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/9)): approved, then merged by UG, the author, on Fri 27 Nov

**Led by:** Daniel Sticker (stickerdaniel)

## 2026-11-27 — CP2 code steward rotation
**What:** I (stickerdaniel) am the code steward on Thu 26 Nov, UG on Fri 27, sohanksome on Sat 28 morning and heyvrann on Sat 28 afternoon. The steward reviews and merges the PRs that are ready during the slot, never their own.\
**Why:** The whole team planned it beforehand. For CP2, each of us needs a steward turn recorded in `DECISIONS.md`, and if we merge as we go, merge day stays small.\
**Alternative rejected:** Merging everything on merge day.\
**Led by:** Daniel Sticker (stickerdaniel), proposed in the CP2 plan ([#16](https://github.com/sohanksome/AI-in-the-loop-lab-3/pull/16))

## 2026-11-27 — CP2 code steward rotation 2 review status
**What:**
1. **C2** ([#20](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/20)): approved and merged
2. **C3** ([#21](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/21)): approved and merged
3. **C4** ([#23](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/23)): approved, then merged by sohanksome, the author

**Led by:** UG (UGisBusy)

## 2026-11-27 — Keep the evaluation contexts on Google Drive (C6)
**What:** The saved PR contexts in `bot/evaluation/contexts/` and the run results in `bot/evaluation/out/` stay out of git and are shared on Google Drive. `repeat.py` runs only the contexts that are present.\
**Why:** The 4 contexts are about 780 KB of copied PR data, and a reviewer only needs them to rerun the evaluation.\
**Alternative rejected:** Committing them, or trimming them, which would measure a prompt the bot never sends.\
**Led by:** UG (UGisBusy)

## 2026-11-28 — CP2 code steward rotation 3 review status
**What:**
1. **[#22](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/22)** (record the CP2 scope and rotation): approved and merged
2. **[#26](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/26)** (handle an empty commit message): merged after Daniel's approval
3. **C6** ([#25](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/25)): first requested changes, because a `fail_if` example quotes one of the evaluated PRs, then approved and merged
4. **C7** ([#27](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/27)): approved by Daniel and merged by heyvrann, the author, not reviewed by sohanksome
5. **D1** and **D2** ([#18](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/18)): approved and merged on Sun 29 Nov
6. **D4** ([#31](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/31)): approved and merged on Sun 29 Nov
7. **D3** ([#28](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/28)): sohanksome's own PR, left for another steward to review and merge

**Led by:** sohanksome

## 2026-11-28 — CP2 code steward rotation 4 review status
**What:**
1. **C5** ([#29](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/29)): approved and merged
2. **C8** ([#30](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/30)): approved by Daniel and merged by heyvrann, the author
3. **D3** ([#28](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/28)): approved, not merged yet

**Led by:** heyvrann

## 2026-11-28 — Price each review from a hard-coded price table (C7)
**What:** `report.json` gets a `usage` field with the review's input, output and cache tokens and its cost in USD. `bot/cost.py` computes the USD from the token counts the API returns and a price table copied from Anthropic's pricing page, with the date it was checked. With server-side fallbacks, every attempt is added up at its own model's price.\
**Why:** Issue [#12](https://github.com/sohanksome/PR-message-quality-assurance-bot/issues/12) needs the cost per review on PRs of different sizes before we cut anything, and the Action only has a normal API key. A model without a listed price records `usd: null` instead of failing the review.\
**Alternative rejected:** Reading the cost from the Usage and Cost API, which needs an admin key and reports per day, not per request; estimating from prompt characters, which misses output and thinking tokens.\
**Led by:** heyvrann

## 2026-11-28 — Dependency release notes don't state the project's problem (C5)
**What:** `problem_stated` in `bot/criteria.json` now says that release notes or a changelog copied from a dependency don't count as saying what was wrong. A Renovate PR that only copies the dependency's release notes fails the point.\
**Why:** The prompt suite's first round found the bot passing `problem_stated` on linkedin-mcp-server #1548, a Renovate bump, because the copied release notes described the action's old behavior. Those notes describe the dependency, not a problem in the project.\
**Alternative rejected:** Changing `expected.json` to accept the bot's reading, which would only move the expected answers, not fix the rule.\
**Led by:** sohanksome

## 2026-11-28 — Re-review edits the bot's comment, failures keep the last review (C8)
**What:** The bot keeps one review comment per PR. `bot/post_comment.py` finds the newest comment by `github-actions[bot]` that contains `<!-- pr-bot-report -->` and edits it, or posts one if there is none. Dry runs, dummy reports and the usage message carry `<!-- pr-bot-preview -->` and update a separate preview comment, so they never replace the review (stickerdaniel's review of [#30](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/30)). A failed run puts a short note with the run link on top of that comment and keeps the previous review below it; further failures only replace the note, and the next successful review removes it.\
**Why:** Before, every `/review` added a comment, so a PR collected old reports and contributors had to find the newest one. Keeping the last review on a failure means one broken run doesn't hide the contributor's to-do list. Matching the author as well as the marker means the bot never edits a person's comment that quotes it.\
**Alternative rejected:** Posting each failure as its own comment, which leaves one comment per failed run on the PR after the next success; deleting the old comment and posting a new one, which keeps the comment at the bottom but loses its place in the conversation and its edit history.\
**Led by:** heyvrann

## 2026-12-09 — The reviewer should use the repos agentic setup
**What:** The new reviewer starts the maintainers coding agent, with the setup from the repo (instructions, settings, skills, hooks).\
**Why:** Maintainers tune their agent for the repo. Our CP2 bot ignored all of that and only saw a fixed prompt.\
**Alternative rejected:** A fixed prompt against one model API, like the CP2 bot.\
**Led by:** Daniel

## 2026-12-09 — The agent runs in its terminal UI through Herdr
**What:** The agent runs in its normal terminal UI, and Herdr drives it.\
**Why:** Some features only exist in the TUI, for example Claude Code’s Code Mode is missing in `claude -p`. Herdr works for any agent, so we don’t have to write an adapter per agent.\
**Alternative rejected:** Headless modes like `claude -p`.\
**Led by:** Daniel

## 2026-12-09 — Models go through CLIProxyAPI
**What:** Agent and model are separate. CLIProxyAPI sits in between and can use a subscription.\
**Why:** One review cost about 0.31 USD with the API key, and our shared key had a 5 USD limit. We had to use our own money to buy expensive api credits. A subscription doesn’t bill per token.\
**Alternative rejected:** One provider API key in a repo secret.\
**Led by:** Daniel

## 2026-12-11 — The agent runs in a gVisor sandbox without network
**What:** The agent runs in a gVisor container with no network. A broker on the host has the credential and forwards model calls.\
**Why:** This is the sandbox we decided on 26 Nov. The agent now reads the PR’s files, and the CP2 key was readable by everyone with write access.\
**Alternative rejected:** Running the agent directly on the runner.\
**Led by:** Daniel

## 2026-12-11 — TypeScript with Effect on Bun, under `reviewer/`
**What:** The reviewer is written in TypeScript with Effect, compiled with Bun, and lives under `reviewer/` in this repo.\
**Why:** Builds stay fast and all of us can read the code. Effect cleans up the container and socket when something fails. Same repo, so everyone’s PRs count, the Python bot stays our fallback if the new reviewer implementation fails.\
**Alternative rejected:** Rust, because a source build of the broker alone took 52 s on a hosted runner. A separate repo.\
**Led by:** Daniel

## 2026-12-13: Which review steps need an agent?

**What:** We kept the three checks we can answer from the description in code. For questions like “Does the summary match the change?”, we chose a coding agent that can follow a reference from the diff to a file it needs. I presented this split at the Google Meet after trying it in a prototype.\
**Why:** [Week 13](https://csic30216-fall26.denniswang.net/calendar/) asked when an agent is the right tool. In CP2 we chose the context before we knew what the reviewer would need. In [ten reviews](docs/interim_evaluation.md#cost-what-does-a-review-cost), input accounted for 93% of the cost. We want to check a claim against the relevant code without sending every changed file up front. We still need to measure total usage across all turns.\
**Alternative rejected:** Lowering the Python script’s context cap alone. A smaller prompt can still include a large unrelated file and miss an unchanged caller. We keep the Python bot available while we test the new reviewer.\
**Led by:** Daniel

## 2026-12-15 — CI signs in with a Claude subscription through CLIProxyAPI

**What:** In the review job, CLIProxyAPI 8.1.8 reads a Claude OAuth file from a short-lived environment secret. The file stays in a private directory under `$RUNNER_TEMP` for one job, and the publish job never gets it. We delete the secret after each test round.\
**Why:** This applies the 9 Dec decision to the hosted runner. In one [live run](https://github.com/stickerdaniel/prq-spike/actions/runs/49493843343) in our spike repo, a [real review](https://github.com/stickerdaniel/prq-spike/pull/5#issuecomment-7644504283) with 2,379 output tokens reached the PR, and the logs contain no token.\
**Alternative rejected:** `claude setup-token`, a Claude Code login that gives up the separation of agent and model from 9 Dec. A project API key, which bills per token (about 0.31 USD per review for the CP2 bot).\
**Led by:** Daniel

## 2026-12-16 — The new reviewer is our prototype
**What:** We submit the new reviewer. N2 (heyvrann) and N4 (UGisBusy) are still missing, so the cut check moves to 18 Dec.\
**Why:** It is the only prototype with a [live model review](https://github.com/stickerdaniel/prq-spike/pull/5#issuecomment-7644504283). The Python bot would need a paid API key.\
**Alternative rejected:** The Python bot.\
**Led by:** Daniel

## 2026-12-16 — No score in Comb's comment
**What:** I dropped the 0 to 100 score. Findings are grouped as P1 Fix first, P2 Before merge and P3 Polish, each with evidence and a fix ([design in #37](https://github.com/sohanksome/PR-message-quality-assurance-bot/issues/37#issuecomment-7757515295)).\
**Why:** The score came from the CP2 bot and invites edits for points.\
**Alternative rejected:** Porting the CP2 score and layout.\
**Led by:** Daniel

## 2026-12-16: Use private linkedin-mcp-server clone for user sessions
**What:** The E2 user sessions run in a private copy of linkedin-mcp-server. The two tasks are real PRs from that project, [#1561](https://github.com/stickerdaniel/linkedin-mcp-server/pull/1561) (`search_people` pagination) and [#1530](https://github.com/stickerdaniel/linkedin-mcp-server/pull/1530) (`max_scrolls` for `get_feed`), each opened with a faulty draft description. See [docs/outcome_sessions.md](docs/outcome_sessions.md).\
**Why:** We use a private copy of linkedin-mcp-server for two reasons. First, the test PRs stay off the real project, and only the team sees participants' GitHub usernames. Second, linkedin-mcp-server is the project Comb is built for, so once Comb's reviews provide actual value, it can move straight to the public repo.\
**Alternative rejected:** A tiny standalone demo repository (Wordstats-demo, a one-file Python script). It is easier for participants to understand, but the results would only show how the bot does on a toy project.\
**Led by:** Daniel

## 2026-12-20 — CP3 code steward turn of sohanksome, recorded late
**What:** My [proposed window](docs/cp3_evidence.md#steward-rotation) was 14 Dec noon to 15 Dec noon, for N2, N4, N5 and E1. I reviewed all four, but on 16 and 17 Dec, after the window, and this record comes on 20 Dec.
1. **N5** ([#44](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/44)): [approved with three comments](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/44#pullrequestreview-6368070757) on 16 Dec (oldest marker comment, `/collaborators` permission values, unreadable criteria file); merged by heyvrann on 17 Dec
2. **N2** ([#49](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/49)): [approved with comments](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/49#pullrequestreview-6367766194) on 16 Dec, then [rechecked the fixes on `6e84a05`](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/49#pullrequestreview-6391527941) and merged on 17 Dec
3. **N4** ([#52](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/52)): [approved](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/52#pullrequestreview-6391603385) on 17 Dec after running the N7 cases through the real functions; merged by Daniel on 17 Dec
4. **E1** ([#51](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/51)): [approved](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/51#pullrequestreview-6391632115) on 17 Dec and [again after the revision](https://github.com/sohanksome/PR-message-quality-assurance-bot/pull/51#pullrequestreview-6393614054); merged by Daniel on 20 Dec

**Led by:** sohanksome

## 2026-12-21: The agent can use the repository's skills
**What:** The Claude profile adds the Skill tool, so the agent can load the skills the repository keeps under `.claude/skills` at the trusted revision.\
**Why:** The 9 Dec decision says the agent works with the repository's setup, skills included. Since [#42](https://github.com/sohanksome/Comb/pull/42), the profile allowed only Read, Glob, Grep and Write, and Claude Code loads skills only through the Skill tool. Skills come from the trusted revision, never from the PR, and without a shell they only add instructions.\
**Alternative rejected:** Keeping skills off until the agent can run commands.\
**Led by:** Daniel
