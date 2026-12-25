# Experiments

One file for each experiment. Pushing a new file starts it on GitHub's computers, so what is going to be tried is public before anybody knows the result. The logs and all tested brains are then stored in the branch `results/<name>`.

- `pilot-…`: trying out whether the program and the task work. Not part of the comparison.
- `chair-final…`: the comparison itself, by the rules in [docs/EXPERIMENT.md](../docs/EXPERIMENT.md).
- `…-qualifier…`: which five ways of practising an event gets, by the rules in [docs/EXPERIMENT-EVENTS.md](../docs/EXPERIMENT-EVENTS.md).
- `…-basics-…`: what two opponents have to learn alone before they may fight. `…-battles-…`: the duels.

In a file: `event` says what is practised (`chair` if missing), `rooms` and `seeds` say who practises, `hours` for how long at most (simulated), and `climb` up to which level an AI goes on after it has learned the one below (1 if missing). `duels` is how many hours an AI then fights against its own past, and `from` the number of an earlier run whose AIs go on practising.
