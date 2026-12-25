# The experiment: which way of practising works best?

*Written before the official runs start. Changes after that are listed at the end, with the date and the reason.*

## The question

Everybody practises: a sport, an instrument, maths. But there are different ways to do it. You can just try again and again. You can listen to a coach. You can keep a notebook and go back to old mistakes.

Computers can practise in all of these ways, and with computers we can do something that is impossible with people: give every learner exactly the same body, the same task, the same first brain and the same number of hours, and change **only the way of practising**.

**Task:** sit on a chair, tip it back 12° or more, and hold it there for 10 unbroken seconds. (In a simulation. Please do not try this yourself.)

## Five ways of practising, and pure luck

| Room | In plain words | Known as | What it can use to learn |
|---|---|---|---|
| Pure luck | draws new brains and keeps the luckiest | control group | nothing |
| Keep what worked | many copies try, the better half leads | ES, Evolution Strategies | the final score of every whole try |
| With a coach | every movement is judged | PPO, Proximal Policy Optimization | its own movements, and a coach who judges every single one |
| Think twice | a notebook, one best movement, slow to change | TD3, Twin Delayed Deep Deterministic Policy Gradient | two coaches, and every old moment |
| With a notebook | a notebook, and credit for variety | SAC, Soft Actor-Critic | two coaches, and every old moment |
| In its head | learns to predict, then also practises in its imagination | MBPO, Model-Based Policy Optimization | the same as SAC, and moments that it imagined |

Pure luck is the control group. A way of practising that does no better than pure luck has not taught anything.

### How each room differs from the others

- **Pure luck.** It never builds on what it has. Every round it rolls the dice again.
- **Keep what worked (ES).** It builds on what it had: 64 slightly changed copies of the brain each try once, and the next brain leans towards the better half. But it only sees the final score. It does not know which movement earned it.
- **With a coach (PPO).** It keeps one brain and varies the *movements*. A second brain, the coach, learns to predict how well things are going, and every movement is judged by what it did to that prediction. Even in a bad try, three perfect seconds at the start can earn praise. It learns from its tries once and then forgets them.
- **With a notebook (SAC).** It has coaches too, two of them, and believes the more careful one. The big difference: it writes down the latest 300,000 moments (100 minutes) and keeps going back to them; on average every moment is studied about 64 times. It also gets a little extra credit for trying different things.
- **Think twice (TD3).** A cousin of SAC: the same notebook, the same number of coaches, the same amount of study. Its habits differ. It settles on one best movement for every situation instead of a range of good ones, so there is no credit for variety. It changes its habits only after its coaches have studied twice. And when its coaches look ahead, they blur the picture a little, so that one lucky guess is not mistaken for a good movement.
- **In its head (MBPO).** It studies exactly like SAC, with one addition: it also learns to predict what will happen next. From real moments it imagines short pieces of a tenth of a second, and three quarters of what it studies is imagined. Because it has so much more to study, it studies twice as much.

Two pairs are close relatives on purpose. SAC and MBPO differ only in the imagination and the extra study that comes with it, so if one does better we know the reason. SAC and TD3 differ in the habits above, so there we know which *bundle* did better, not which habit. All other neighbours differ in more: there we can say which room did better, but not which single habit was the reason.

### The qualifier: which five are best suited?

*The rules were added on 2026-12-23, before any candidate had finished. The five finalists were fixed on the same evening.*

Every event of the sports day compares the five ways of practising that suit **that event** best, so they first have to qualify, as in real sports. Candidates for the chair were ways of practising that can learn finely graded movements from their own tries, each a well-known representative of a different idea: the five above, and **Compare with others** (GRPO, Group Relative Policy Optimization), which tries 8 times from the same start and does more of what it did in the better tries.

- Three AIs per candidate (numbers 101 to 103), 24 hours of practice each. Pure luck takes part as the control group. It is not a candidate and is always in the final.
- Order: first by how many of the three learned the task, then by the middle value of the hours they needed, then by how long they held the chair in the last test. **The best five go to the final.**
- In the final everybody starts from zero with new numbers (1 to 5). The results of the qualifier do not count there. Otherwise whoever was lucky in the qualifier would take that luck along.

<!-- qualifier -->
**Result: GRPO is out.** None of its three AIs learned the task, and in the last test the middle value was 0 seconds for all three.

| Place | Way of practising | Learned | Hours each AI needed |
|---|---|---|---|
| 1 | SAC | 2 of 3 | 10.8, 14.3, not learned |
| 2 | ES | 2 of 3 | 14.0, 14.6, not learned |
| 3 | TD3 | 2 of 3 | 6.3, 20.0, not learned |
| 4 | PPO | 2 of 3 | 18.3, 23.5, not learned |
| 5 | MBPO | 1 of 3 | 7.8, not learned, not learned |
| out | GRPO | 0 of 3 | |
| control | Pure luck (two AIs) | 0 of 2 | |

The five finalists were fixed on 2026-12-23, when four AIs of TD3 and MBPO were still practising. They could no longer change who is in the final, only the order.

Why GRPO does badly here: it judges a try as a whole. If a try did worse than the others, even three perfect seconds at the start count as bad. That works well for language models, where a whole answer is right or wrong, which is what it was invented for. In 14 seconds of balancing, with 700 movements, hardly anything is left of the difference that one movement made.
<!-- /qualifier -->

### What we left out, and why

- **REINFORCE** (1992) is the grandparent of PPO and GRPO: do more of what came before a good score. Both contain this idea and improve it.
- **CMA-ES, ARS** are close relatives of ES. **TQC, REDQ, CrossQ** and other newer methods improve the machinery of SAC, not the way of practising: a visitor would not see a new idea.
- **TD-MPC2, Dreamer** also have imagination, but they plan ahead during the test or need a much bigger brain. Here every AI must do the test with the same small brain and without aids. MBPO is the representative that fits.
- **DPO, RLHF** and other methods made only for language models need people to compare answers. There is no such data here.

### Later: one more room

"Watch a champion" (imitation learning) can only open once an AI has learned the task, because somebody has to be the champion. It will be reported separately and not mixed with the others, and the champion's hours of practice will be added to its own.

## What is the same in every room

- The body, the chair, the physics and the judge.
- The score for every moment (chair tipped, balance, no jerky movements, little effort). Just sitting there earns almost nothing.
- The size and shape of the brain (2,731 numbers). Coaches and notebooks are aids for practice: they are taken away for every test.
- The first brain: AI 1 starts with the same brain in every room, and so do AI 2 to AI 5.
- The amount of practice, counted in simulated hours. Computing time is measured too, but reported separately.
- The tests: the same 20 starting positions after every 15 minutes of practice, without any random variation. Nothing is learned from tests.
- The exam: after two tests in a row with 16 or more successes, 100 starting positions never used before. **"Learned" means 80 or more of 100.**

## What we measure

1. **Main result:** hours of practice until "learned". An AI that has not learned when its 36 hours are used up counts as "not learned", not as zero.
2. **Second result:** how long the chair is held in the last test (the middle value of 20 attempts, 0 to 10 seconds), averaged over the 5 AIs of a room.
3. **Reliability:** how far apart the 5 AIs of one room are. A way of practising that works only for a lucky one is not a good way.

## What we expect

Written down now so that we cannot pretend later that we knew it all along:

- **H1.** Every way of learning beats pure luck.
- **H2.** A coach who judges every movement (PPO) needs less practice than looking only at the final score (ES).
- **H3.** Going back to old tries (SAC) needs less practice than forgetting them (PPO), but more computing time.
- **H4.** Practising in your head as well (MBPO) needs less practice than practising only for real (SAC).
- **H5.** Credit for trying different things (SAC) needs less practice than settling early on one best movement (TD3).

The qualifier already gives hints about some of them. That is why the final uses new AIs, and why we do not change the list any more.

## How we decide

- Two rooms are called different only if the AIs of one room are better in at least 23 of the 25 possible pairs (one AI from each room; a tie counts half). By pure chance alone, 5 against 5 look that different in only about 3 of 100 cases. Otherwise we say "no clear difference".
- Only the nine comparisons needed for H1 to H5 count as results: each of the five against pure luck, PPO against ES, SAC against PPO, MBPO against SAC and SAC against TD3. Whoever compares everything with everything will always find something by chance, so any other difference is called a hint. Even with nine comparisons, there is a chance of about 1 in 4 that one of them looks different by pure luck. One result alone is therefore weaker than several that point the same way.
- We report every AI, also the ones that fail.
- With 5 AIs per room and one task, the result is about **this task, with these settings**. It does not show that one method is better in general.

## Settings

Every algorithm starts from the settings its inventors or common textbooks recommend. Relatives share their settings: SAC, TD3 and MBPO have the same notebook and the same coaches. Pilot runs with other seeds (101 and up) may be used to fix faults, at most three rounds for each algorithm. After that, nothing is changed. The pilot AIs are not part of the result.

### Pilot rounds so far (seed 101, not part of the result)

| Round | What was wrong | What was changed |
|---|---|---|
| 1 | GRPO and PPO shook so much while trying things out that an attempt lasted half a second | their first variations are 15% instead of 40% of a joint's way; SAC studies after every 5 seconds of practice instead of every 20 |
| 2 | GRPO and PPO differed in more than the judge | they now practise in exactly the same way |
| 3 (PPO only) | The coach's own small errors were as large as the scores it had to judge | it sees the scores ten times larger, as the coaches of SAC always did |

PPO has used its three rounds. Its settings are final. TD3 and MBPO came later and needed no round.

The final gives every AI **36 hours**. In the qualifier with 24 hours the slowest AIs that learned it needed 23.5, so 24 would cut off some that are nearly there.

One more change concerns the task itself and is the same for all rooms. At first, every second in the chair earned a point, tipped or not. Sitting still for the whole attempt was then worth more than any tip shorter than about 4 seconds, and all four learning methods settled for sitting still. Now there are no points for just staying in the chair. People fall into the same trap when a reward pays for something other than the goal; a classic essay on it is Steven Kerr's "On the folly of rewarding A, while hoping for B" (1975, [reprinted 1995](https://doi.org/10.5465/ame.1995.9503133466)).

## What people may learn from it

An AI is not a student. If the notebook wins here, that does not prove that notebooks help people. What it can do is show clearly *why* a habit helps a learner that has nothing else going for it, and give us a question that is worth testing on ourselves.

## Changes after the start

Nothing was changed in the first final. But we found a limitation after all but one of the 30 AIs had finished (2026-12-24).

**The muscles never get tired of speed.** A real muscle pushes less the faster it moves. In this experiment every joint keeps its full strength at any speed ([D-077](DECISIONS.md)). Balancing is slow, so this hardly matters while the chair is held. But some AIs throw the chair back with a jerk that no person could make. We let every AI that had learned the task sit 100 new starting positions twice, with the muscles it learned with and with human muscles (`scripts/controls-chair.ts`):

| AI | as it learned | with human muscles |
|---|---|---|
| PPO 1 | 86 | 92 |
| PPO 2 | 84 | 93 |
| PPO 3 | 89 | 95 |
| ES 2 | 97 | 94 |
| ES 3 | 89 | 61 |
| TD3 1 | 93 | 90 |
| TD3 2 | 93 | 0 |
| MBPO 2 | 78 | 82 |
| MBPO 5 | 83 | 86 |
| SAC 1 | 75 | 46 |
| SAC 2 | 75 | 0 |

Nobody practised with the human muscles, so a low number does not mean that this way of practising could not learn it with them. It means that what this AI learned needs superhuman speed.

The first column shows something else too. An AI may try the exam again and again until it passes, so a few passed with some luck: on new starting positions they are slightly below 80.

### Result of the first final (old muscles)

*Evaluated on 2026-12-24 by the rules above, with `scripts/compare.ts`, after the last of the 30 AIs had finished.*

| Room | Learned | Hours each AI needed | Last test, average of the 5 AIs (worst to best) |
|---|---|---|---|
| PPO | 3 of 5 | 9.3, 14.0, 18.0 | 6.1 s (0.3 to 10) |
| SAC | 2 of 5 | 17.0, 20.8 | 6.6 s (0 to 10) |
| TD3 | 2 of 5 | 3.0, 20.5 | 5.1 s (1.5 to 10) |
| MBPO | 2 of 5 | 2.0, 27.0 | 4.8 s (0.2 to 10) |
| ES | 2 of 5 | 9.2, 13.3 | 4.4 s (0 to 10) |
| Pure luck | 0 of 5 | | 0.0 s (0 to 0.1) |

- **Main result (hours until learned): no clear difference in any of the nine comparisons**, not even against pure luck. The nearest is PPO against pure luck, with 20 of 25 pairs.
- Second result (last test): PPO, TD3 and MBPO held the chair longer than pure luck in 25 of 25 pairs. For SAC and ES it was 22 of 25, one short of clear.
- So H1 is supported for three of the five ways, and only by the second result. H2 to H5 are open: this final does not show that any way of practising is better than another.
- Inside every learning room some AIs held the chair for 10 seconds and others for less than 2. That is far more than the difference between the averages of these rooms (4.4 to 6.6 seconds).

### The second final, with human muscles

*Written on 2026-12-24, before it began.*

We run the whole final again (`chair-final-human`). **Only the muscles are different.** The five ways of practising, the control group, the numbers 1 to 5, the 36 hours, the settings, the questions H1 to H5 and the rules for deciding stay exactly as they are on this page.

- **The second final is the main result**, whatever comes out, because only there can the figures do what people can do.
- The first final stays public and is reported next to it. If an answer is different in the two, we say so.
- The five finalists were chosen in a qualifier with the old muscles. We do not repeat it. GRPO might have done better with the new ones; we cannot know.
- When we wrote this, we knew the results of the first final, so H1 to H5 are no longer blind guesses. We do not change them.

### Ten AIs in every room instead of five

*Written on 2026-12-24, before any AI of the second final had begun to practise.*

The first final could not tell the five ways of practising apart, and could not even show for every one of them that it beats pure luck. Inside a room the AIs differ so much that five are too few. So we asked: if the second final turned out like the first one, how often would we see a clear difference? We drew rooms of five and of ten from the results of the first final, 3,000 times each:

| Comparison (last test) | 5 AIs per room | 10 AIs per room |
|---|---|---|
| PPO, TD3 or MBPO against pure luck | always | always |
| ES against pure luck | 32% | 88% |
| SAC against pure luck | 33% | 88% |
| one way of learning against another (H2 to H5) | 3% or less | 8% or less |

By hours until learned, ten AIs see a clear difference between PPO and SAC in 18% of cases, and in all the other comparisons of H2 to H5 in 2% or less.

- **What changes:** the numbers 6 to 10 join the numbers 1 to 5 in every room, also in the control group (`chair-final-human-more`). That makes 60 AIs. The program has grown since the first five were started (new events), so we let AI 6 of every room practise for a quarter of an hour with both versions: the brains are the same, byte for byte.
- **The rule for ten against ten: at least 79 of the 100 pairs.** By chance alone that happens in 2.9% of cases. The old rule, 23 of 25, happens in 3.2%, so the new one is no easier. (78 pairs would be 3.6%.) `src/train/compare.ts` counts all possible orders to find this number.
- **No result before the end.** Everybody can watch the AIs practise, but the page gives no answer to H1 to H5 until all AIs that belong to the question have finished. Whoever looks earlier and stops when the result is nice will find something by chance.
- **If the time is too short:** if not all 60 have finished on 10 January 2027, only the numbers 1 to 5 count, with the old rule. The date decides that, not the results.
- **What we do not expect:** a ranking. The table shows that even with ten AIs most differences between the five ways would probably stay unclear. "We could not find a difference" is then our answer, and an honest one.

### Result of the second final (human muscles, 25 December 2026)

All 60 AIs have finished, 2.48 million attempts. This is the main result.

| Way of practising | Learned it | Hours needed by those | Last test, average (all ten AIs) |
|---|---|---|---|
| PPO | 8 of 10 | 5.3 to 27.3 | 8.6 s (0.1 to 10) |
| SAC | 8 of 10 | 7.8 to 34.3 | 9.0 s (0.1 to 10) |
| TD3 | 4 of 10 | 8.8 to 26.0 | 5.1 s (0.3 to 10) |
| MBPO | 4 of 10 | 1.0 to 6.8 | 5.2 s (0 to 10) |
| ES | 3 of 10 | 8.9 to 13.9 | 3.8 s (0.6 to 10) |
| Pure luck | 0 of 10 | | 0.2 s (0 to 0.9) |

Pairs won by the first one, 79 of 100 needed:

| Question | Learned sooner | Held longer in the last test | Answer |
|---|---|---|---|
| H1 PPO against pure luck | 90 | 98 | better in both |
| H1 SAC against pure luck | 90 | 98 | better in both |
| H1 TD3 against pure luck | 70 | 98 | better in the last test |
| H1 MBPO against pure luck | 70 | 82 | better in the last test |
| H1 ES against pure luck | 65 | 96 | better in the last test |
| H2 PPO against ES | 73 | 75 | no clear difference |
| H3 SAC against PPO | 42 | 54 | no clear difference |
| H4 MBPO against SAC | 46 | 25 | no clear difference |
| H5 SAC against TD3 | 69 | 72 | no clear difference |

- **H1 is supported for all five ways of practising.** For PPO and SAC the main result says so, for the other three only the second result.
- **H2 to H5 stay open.** Nobody is clearly better than anybody else. PPO and SAC taught twice as many AIs as the others, but by the rule written down before this can still be chance.
- *A hint, not a result:* MBPO either learned very early (after 1 to 7 hours) or not at all.
- *Compared with the first final:* there PPO had 3 of 5, SAC and the others 2 of 5, and only three ways beat pure luck clearly. With ten AIs in every room we now see it for all five. No answer has turned around.
- *Reliability:* in every room there is an AI that held the chair for 10 seconds and one that held it for less than a second. Luck at the start of learning matters more than the way of practising.

