# Experiments

One file for each experiment. Pushing a new file starts it on GitHub's computers, so what is going to be tried is public before anybody knows the result. The logs and all tested brains are then stored in the branch `results/<name>`.

- `pilot-…`: trying out whether the program and the task work. Not part of the comparison.
- `rooms`: the comparison itself, by the rules in [docs/EXPERIMENT.md](../docs/EXPERIMENT.md).

In a file: `event` says what is practised (`chair` if missing), `rooms` and `seeds` say who practises, `hours` for how long at most (simulated), and `climb` up to which level an AI goes on after it has learned the one below (1 if missing).
