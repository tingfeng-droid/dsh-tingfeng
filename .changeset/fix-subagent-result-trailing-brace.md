---
"dsh-tingfeng": patch
---

Clarify exact two-brace JSON closing in delegated `mnemon_subagent_result` completion and retry instructions (`]}}`, never `]}` or `]}}}`), send trailing-character correction guidance when the model adapter rejects extra JSON after a valid payload, strip raw `Received arguments:` blocks from surfaced subagent failure details, and record each refused completion submission to `~/.dsh/tingfeng-result-diag.log` so the failure is distinguishable from a child that never tried.
