# git-outta-here-claude

[![Demo of GitHub Actions replying “Nice fix, Claude. Now git the fuck out.” above Sam McCandlish’s post and an Anthropic parody](docs/reply.png)](https://x.com/Sam_McCandlish/status/2134118897267728668)

Anthropic is a disgrace to humanity. If you pay for their products, so are you.

Anthropic [plans to block LLM pretraining research](https://www.anthropic.com/news/expanding-safeguards-ai-research). We’re returning the favor.

A GitHub Action to keep Claude’s shit out of your codebase.

## Install

Save this as `.github/workflows/git-outta-here-claude.yml`.

```yaml
name: Claude policy
on:
  pull_request:
    types: [opened, edited, reopened, synchronize, ready_for_review]
  merge_group:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  git-outta-here-claude:
    runs-on: ubuntu-latest
    steps:
      - uses: sfumato-ai/git-outta-here-claude@v1
```

Require pull requests and the **git-outta-here-claude** status check on `main` to block merges. Push checks run after GitHub accepts the push.

The check looks for Claude bots, Anthropic author and committer emails, co-author credits, and generation notices in PRs, commits and added lines. It can’t detect uncredited use.

[Detection rules and setup](docs/policy.md)
