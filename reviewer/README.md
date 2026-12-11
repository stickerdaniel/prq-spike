# prq

`prq` reviews a pull request description against a criteria file when a maintainer comments `/review`. A coding agent judges the points that need reading. It runs in a gVisor sandbox without network, and an inference broker on the host holds the only credential. The bot posts one comment per pull request and updates it on the next `/review`.

## Install on a GitHub repository

1. Copy `templates/github/review.yml` to `.github/workflows/prq-review.yml` on the default branch.
2. Set `PRQ_SOURCE_REPOSITORY` and `PRQ_SOURCE_SHA` in that file to the repository and the full commit of `prq` you trust.
3. Add `.prq/criteria.json` and `.prq/config.toml` on the default branch. `test/fixtures/criteria.json` is a working criteria file.
4. Create the environment `prq` under Settings → Environments, and add the secret `PRQ_UPSTREAM_TOKEN` to it.
5. Comment `/review` on a pull request. Only users with write, maintain or admin permission start a review.

`.prq/config.toml` for a Claude subscription token through the bundled sidecar:

```toml
agent = "claude"
model = "claude-opus-5-5"

[upstream]
url = "http://127.0.0.1:1"

[sidecar]
provider = "claude"
model = "claude-opus-5-5"

[budget]
requests = 60
request_bytes = 4000000
response_bytes = 8000000
in_flight = 4
deadline_seconds = 900
```

Without `[sidecar]`, the broker sends requests to `upstream.url` with `PRQ_UPSTREAM_TOKEN` as the key.

The workflow, `.prq/` and the agent setup always come from the default branch at the commit of the event. Files from the pull request are mounted read-only at `/candidate` and never run.

## Develop

```sh
bun install
bun run check
bun test
PRQ_CLIPROXY=/path/to/cli-proxy-api bun test test/sidecar.test.ts
HERDR=/path/to/herdr-linux bash acceptance/mock-run.sh
```

`acceptance/mock-run.sh` needs Linux with Docker and the `runsc-prq` runtime, or `PRQ_UNSAFE_RUNC=1` for a local run under runc.
