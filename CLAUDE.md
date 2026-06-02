@AGENTS.md

## Code Philosophy (see `.claude/code-philosophy.md` for full rationale)

These principles guide every design decision:

1. **Pragmatic FP** — Pure functions by default. Immutability. Composition over inheritance. Side effects at the edges.
2. **Single Level of Abstraction** — Each function operates at one level. Don't mix "what" and "how."
3. **Pragmatic DDD** — Ubiquitous language, bounded contexts, value objects. Skip the ceremony.
4. **Testability by construction** — If it's hard to test, the design is wrong. No hidden dependencies.
5. **Simple Made Easy** — Decomplect. Prefer data over objects. Be suspicious of convenience.
6. **Boring code** — Optimize for the reader. Obvious beats elegant. Never clever.
7. **Connascence** — Prefer weaker coupling. Meaning → name. Position → named params. Stronger coupling stays local.
8. **Feedback-first design** — Every decision judged by "how fast can I get feedback?" Push validation left.
9. **Engineering discipline** — Small reversible steps. Modularity. Build the simplest thing, get feedback, evolve.

When principles conflict, **feedback-first design is the tiebreaker.**

