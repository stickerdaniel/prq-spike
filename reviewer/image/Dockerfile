FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070
ARG CLAUDE_CODE_VERSION=2.1.341
RUN apt-get update \
 && apt-get install --yes --no-install-recommends ca-certificates git ripgrep \
 && rm -rf /var/lib/apt/lists/* \
 && npm install --global "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force
COPY entrypoint.sh /usr/local/bin/prq-entrypoint
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/prq-entrypoint"]
