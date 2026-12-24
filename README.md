<img src="assets/looprails.svg" alt="Looprail" width="70" align="left">

# Looprails

Tired of agents skipping steps, babysitting CI, or ignoring failed checks? Looprail is for you! Enforcing every check and resume where it stopped.

[![ci](https://github.com/SkyG-Org/LoopRail/actions/workflows/main-checks.yml/badge.svg)](https://github.com/SkyG-Org/LoopRail/actions/workflows/main-checks.yml)
![Latest Release](https://img.shields.io/github/v/release/SkyG-Org/LoopRail?display_name=tag&label=Latest)

**Docs: [looprails.io](https://looprails.io)**




<p align="center">
  <a href="[https://www.youtube.com/shorts/9Oto489BuHA](https://www.youtube.com/watch?v=sFoy9b-Fej4)">
    <img src="https://i.ytimg.com/vi/sFoy9b-Fej4/hq720.jpg" alt="Watch the video: Looprails" width="400">
  </a>
  <br>
  <a href="https://www.youtube.com/shorts/9Oto489BuHA">▶ Promotional Video Explaining this repo! </a>
</p>

## Summary

Looprails are what skills should have always been. A **controlled workflow process** that confines agents to what they do best, while providing gates that each agent has to abide by.

A skill is a file of instructions an agent tries to follow. On a long task the model picks the order and the checks, and can quietly skip one. looprail puts that structure in a file a program runs.

The file decides the order: what runs first, which command must pass, how many times a fix may loop, and when to ask a person. Agents do the judgment: writing the code, reviewing it, and deciding what a finding means.

One file runs four ways: in a terminal, in a browser, from a program over JSON lines, or from an agent through MCP tools. A run records what finished, so an interrupted run continues where it stopped. An optional operator watches with you and investigates what fails.

The file spec is human and agent readable. You don't need a PHD to understand what is happening.

## Install

On Linux or Apple silicon macOS:

```sh
curl -fsSL https://looprails.io/install.sh | sh
```

Then read the [docs](https://looprails.io) for your first looprail, and the [spec](https://looprails.io/guide/) for the file format, the commands and the glossary.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
