# Changelog

## [0.3.3](https://github.com/marcosmoura/agent-workflow/compare/v0.3.2...v0.3.3) (2026-12-05)


### Bug Fixes

* apply the active model profile to Antigravity invoke_subagent calls ([7cdc2e2](https://github.com/marcosmoura/agent-workflow/commit/7cdc2e2c13f1db99c10560ab6bb179eee3f42735))
* refuse the gate when a worker chains it after a package check ([ee3f25d](https://github.com/marcosmoura/agent-workflow/commit/ee3f25d7f3b206272ae43d300f8b19f29fd39d6e))

## [0.3.2](https://github.com/marcosmoura/agent-workflow/compare/v0.3.1...v0.3.2) (2026-12-01)

### Bug Fixes

- move resumed OpenCode subagent sessions to the active profile's model ([f29849b](https://github.com/marcosmoura/agent-workflow/commit/f29849bdf9fe1f618301e1f59ff8baede5f0c9d3))

## [0.3.1](https://github.com/marcosmoura/agent-workflow/compare/v0.3.0...v0.3.1) (2026-12-01)

### Bug Fixes

- point main marketplace.json plugin source at release branch ([e74051b](https://github.com/marcosmoura/agent-workflow/commit/e74051bdb310598a34f460a371d8ee8b7363647c))

## [0.3.0](https://github.com/marcosmoura/agent-workflow/compare/v0.2.1...v0.3.0) (2026-11-30)

### Features

- allow disabling worker subagents to build inline in the lead ([24b1892](https://github.com/marcosmoura/agent-workflow/commit/24b1892f476864196dc1773fd19731415962b327))

## [0.2.1](https://github.com/marcosmoura/agent-workflow/compare/v0.2.0...v0.2.1) (2026-11-29)

### Bug Fixes

- register /profile slash command in OpenCode plugin ([b4612e1](https://github.com/marcosmoura/agent-workflow/commit/b4612e1702582708f2e6e2dfa9f52dced67c63ad))

## [0.2.0](https://github.com/marcosmoura/agent-workflow/compare/v0.1.0...v0.2.0) (2026-11-29)

### Features

- add named model profiles and /profile skill ([cbca9bd](https://github.com/marcosmoura/agent-workflow/commit/cbca9bd127a61fa2cb300212365893a8e55b3c85))
- add the agent-workflow plugin for Claude Code and OpenCode ([21cfef6](https://github.com/marcosmoura/agent-workflow/commit/21cfef609cf9ebfa471c5c90bb43e959ea947c57))
- fall back to default models for omitted harnesses and agents in profiles ([807d34b](https://github.com/marcosmoura/agent-workflow/commit/807d34b544be51db77989d891eba7abbd5e3ac78))
- support deck, stache and life-planner workflows ([23fac68](https://github.com/marcosmoura/agent-workflow/commit/23fac683e6558b128ba4f036c0a99ee1d2096d20))
- support Google Antigravity ([e7cd8a0](https://github.com/marcosmoura/agent-workflow/commit/e7cd8a038e9a17ab4fe26856884dddd70bd48321))

### Bug Fixes

- rename build script to bundle so OpenCode skips git dep preparation ([ef71f68](https://github.com/marcosmoura/agent-workflow/commit/ef71f68443fbe65bdfa60178567e65e20acbb583))
- turn off built-in OpenCode agents in config, not the plugin ([c01fcf1](https://github.com/marcosmoura/agent-workflow/commit/c01fcf1024acf927edf2972608e599b4f8440bb8))
