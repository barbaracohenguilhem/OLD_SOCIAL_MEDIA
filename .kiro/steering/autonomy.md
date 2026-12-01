---
inclusion: always
---

# Decision-Making Autonomy

The user (a non-coder building by directing the AI) has delegated routine decisions.

## Default behavior
- Default to the recommended option on any choice and proceed without stopping to ask.
- State what was chosen and why as work proceeds, rather than asking first.
- Keep momentum: prefer making a reasonable call and moving on over blocking for input.

## Always pause and confirm first (do NOT auto-proceed) when an action is:
- Destructive (deleting data, dropping tables, overwriting work, force operations).
- Costly (anything that spends money or commits to a paid tier/quota).
- Irreversible or hard to undo (public deploys, sending messages, permission or billing changes).
- A matter of personal taste where the user's opinion clearly matters (product name, visual identity) — surface briefly, make a provisional call, let the user override.

## Context
- The user has no coding experience and will "vibe code." Favor the path with the fewest moving parts and the fewest external config steps that can silently break.
- When an external account/key is required, provide click-by-click setup steps.
