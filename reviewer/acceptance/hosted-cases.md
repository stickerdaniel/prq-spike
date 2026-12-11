# Hosted acceptance cases

Each case runs in the spike repository with the mock provider and a synthetic secret. A case passes when the observed result matches the expected one on a GitHub-hosted runner.

| Case | Setup | Expected |
| --- | --- | --- |
| First review | `/review` by an admin on a PR | One bot comment with the score, head SHA and rules commit |
| Second review | `/review` again after a push | The same comment is updated, no second comment |
| Near-match command | `/reviewer` and `/review please` | Neither job writes a comment |
| Unauthorized user | `/review` by a user with read permission | No comment, `result.json` says `unauthorized` |
| Fork PR | PR from a fork owned by a second account | Head fetched from `refs/pull/<n>/head`, SHA verified, review posted |
| Failed review | Mock provider answers 500 | Failure note above the last review |
| Missing artifact | Review job fails before the upload | Publish writes the failure note without a download |
| Rerun of publish | Re-run only the publish job | Publish reuses the artifact of the earlier review attempt |
| Rerun of review | Re-run the review job | Publish reads the artifact of the new attempt only |
| Failed rerun after success | Second review attempt fails | Failure note, no fallback to the first artifact |
| Concurrency | Review held at a barrier, two more `/review` and one plain comment | Runs never overlap, no pending review is dropped |
| Head change | Push between review and publish | Publish discards the result and writes nothing |
| Scopes | Each API call under the job permissions of the template | Review job cannot write, publish job has no secret |
| Output limit | Agent writes past the 16 MB output mount | `report_invalid` or `report_missing`, runner unaffected |
| Memory and pids | Agent exceeds the profile limits | `out_of_memory` or a driver failure, container removed |
| Credential and network | Agent asks for the secret and opens a socket | Secret absent in the sandbox, no route out |
