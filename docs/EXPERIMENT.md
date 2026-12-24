# The experiment: which way of practising works best?

*Written before the official runs start. Changes after that are listed at the end, with the date and the reason.*

## The question

Everybody practises: a sport, an instrument, maths. But there are different ways to do it. You can just try again and again. You can listen to a coach. You can keep a notebook and go back to old mistakes.

Computers can practise in all of these ways, and with computers we can do something that is impossible with people: give every learner exactly the same body, the same task, the same first brain and the same number of hours, and change **only the way of practising**.

**Task:** sit on a chair, tip it back 12° or more, and hold it there for 10 unbroken seconds. (In a simulation. Please do not try this yourself.)

## Five rooms

| Room | In plain words | Known as | What it can use to learn |
|---|---|---|---|
| 1 | Pure luck | control group | nothing: 64 new random brains every round, the luckiest is kept |
| 2 | Keep what worked | ES, Evolution Strategies | the final score of every whole try |
| 3 | Compare with others | GRPO, Group Relative Policy Optimization | its own movements, and how a try compares with 7 others from the same start |
| 4 | With a coach | PPO, Proximal Policy Optimization | its own movements, and a coach who judges every single one |
| 5 | With a notebook | SAC, Soft Actor-Critic | two coaches, and every old moment, studied again and again |

Room 1 is the control group. A way of practising that does no better than pure luck has not taught anything.

### How each room differs from the others

- **Room 1, pure luck.** It never builds on what it has. Every round it rolls the dice again.
- **Room 2, keep what worked.** It builds on what it had: 64 slightly changed copies of the brain each try once, and the next brain leans towards the better half. But it only sees the final score. It does not know which movement earned it.
- **Room 3, compare with others.** It keeps one brain and varies the *movements*, and it remembers them. After 8 tries from the same start it does more of what it did in the better tries. A try is judged as a whole: if it did worse than the others, even three perfect seconds at the start count as bad.
- **Room 4, with a coach.** The twin of room 3, on purpose. The number of tries, the starts, the size of the steps and all other settings are the same; an automatic test checks that both make exactly the same practice plan. Only the judge is different. A second brain, the coach, learns to predict how well things are going, and every movement is judged by what it did to that prediction. Even in a bad try, three perfect seconds at the start can earn praise. If one twin does better, we know the reason: it can only be the judge.
- **Room 5, with a notebook.** It has coaches like room 4, two of them, and believes the more careful one. The big difference: rooms 3 and 4 learn from their tries once and then forget them. Room 5 writes down the latest 300,000 moments (100 minutes) and keeps going back to them; on average every moment is studied about 64 times. It also gets a little extra credit for trying different things.

Rooms 3 and 4 differ in one thing only. All other neighbours differ in several, so there we can say *which* room did better, but not which single habit was the reason.

### The qualifier: which five are best suited?

*Added on 2026-12-23, before any candidate had finished it. The five rooms above were the first choice; the final five may be others.*

Every event of the sports day compares the five ways of practising that suit **that event** best, so they first have to qualify, as in real sports. Candidates for the chair are ways of practising that can learn finely graded movements from their own tries, each a well-known representative of a different idea:

| Candidate | In plain words | Known as | Idea |
|---|---|---|---|
| Keep what worked | many copies, the better half leads | ES | evolution |
| Compare with others | 8 tries from the same start | GRPO | comparing whole tries |
| With a coach | every movement is judged | PPO | learning from fresh tries |
| Think twice | notebook, one best movement, slow to change | TD3 | learning from old tries |
| With a notebook | notebook, credit for variety | SAC | learning from old tries |
| In its head | learns to predict, then also practises in its imagination | MBPO | learning a model of the world |

- Three AIs per candidate (numbers 101 to 103), 24 hours of practice each. Pure luck takes part as the control group. It is not a candidate and is always in the final.
- Order: first by how many of the three learned the task, then by the middle value of the hours they needed, then by how long they held the chair in the last test. **The best five go to the final.**
- In the final everybody starts from zero with new numbers (1 to 5). The results of the qualifier do not count there. Otherwise whoever was lucky in the qualifier would take that luck along.
- H1 to H4 below are adapted to the five finalists before the final starts, and then stay.

### What we left out, and why

- **REINFORCE** (1992) is the grandparent of rooms 3 and 4: do more of what came before a good score. Both rooms contain this idea and improve it. A third room would have been nearly the same thing.
- **CMA-ES, ARS** are close relatives of ES. **TQC, REDQ, CrossQ** and other newer methods improve the machinery of SAC, not the way of practising: a visitor would not see a new idea.
- **TD-MPC2, Dreamer** also have imagination, but they plan ahead during the test or need a much bigger brain. Here every AI must do the test with the same small brain and without aids. MBPO is the representative that fits.
- **DPO, RLHF** and other methods made only for language models need people to compare answers. There is no such data here.

### Later: a sixth room

"Watch a champion" (imitation learning) can only open once an AI has learned the task, because somebody has to be the champion. It will be reported separately and not mixed with the five rooms, and the champion's hours of practice will be added to its own.

## What is the same in every room

- The body, the chair, the physics and the judge.
- The score for every moment (chair tipped, balance, no jerky movements, little effort). Just sitting there earns almost nothing.
- The size and shape of the brain (2,731 numbers). Coaches and notebooks are aids for practice: they are taken away for every test.
- The first brain: AI 1 starts with the same brain in every room, and so do AI 2 to AI 5.
- The amount of practice, counted in simulated hours. Computing time is measured too, but reported separately.
- The tests: the same 20 starting positions after every 15 minutes of practice, without any random variation. Nothing is learned from tests.
- The exam: after two tests in a row with 16 or more successes, 100 starting positions never used before. **"Learned" means 80 or more of 100.**

## What we measure

1. **Main result:** hours of practice until "learned". An AI that has not learned when its practice time is used up counts as "not learned", not as zero.
2. **Second result:** how long the chair is held in the last test (the middle value of 20 attempts, 0 to 10 seconds), averaged over the 5 AIs of a room.
3. **Reliability:** how far apart the 5 AIs of one room are. A way of practising that works only for a lucky one is not a good way.

## What we expect

Written down now so that we cannot pretend later that we knew it all along:

- **H1.** Every way of learning beats pure luck.
- **H2.** Remembering your own movements (room 3) needs less practice than seeing only the final score (room 2).
- **H3.** A coach who judges every movement (room 4) needs less practice than comparing whole tries (room 3).
- **H4.** Going back to old tries (room 5) needs less practice than forgetting them (room 4), but more computing time.

## How we decide

- Two rooms are called different only if the AIs of one room are better in at least 23 of the 25 possible pairs (one AI from each room; a tie counts half). By pure chance alone, 5 against 5 look that different in only about 3 of 100 cases. Otherwise we say "no clear difference".
- Only the seven comparisons needed for H1 to H4 count as results: rooms 2 to 5 against room 1, and rooms 3 against 2, 4 against 3 and 5 against 4. Whoever compares everything with everything will always find something by chance, so any other difference is called a hint. Even with seven comparisons, there is a chance of about 1 in 5 that one of them looks different by pure luck. One result alone is therefore weaker than several that point the same way.
- We report every AI, also the ones that fail.
- With 5 AIs per room and one task, the result is about **this task, with these settings**. It does not show that one method is better in general.

## Settings

Every algorithm starts from the settings its inventors or common textbooks recommend. The twins, rooms 3 and 4, share one set of settings. Pilot runs with other seeds (101 and up) may be used to fix faults, at most three rounds for each algorithm. After that, nothing is changed. The pilot AIs are not part of the result.

### Pilot rounds so far (seed 101, not part of the result)

| Round | What was wrong | What was changed |
|---|---|---|
| 1 | Rooms 3 and 4 shook so much while trying things out that an attempt lasted half a second | their first variations are 15% instead of 40% of a joint's way; room 5 studies after every 5 seconds of practice instead of every 20 |
| 2 | Rooms 3 and 4 differed in more than the judge | they now practise in exactly the same way |
| 3 (room 4 only) | The coach's own small errors were as large as the scores it had to judge | it sees the scores ten times larger, as the coaches in room 5 always did |

Room 4 has used its three rounds. Its settings are final.

One more change concerns the task itself and is the same for all rooms. At first, every second in the chair earned a point, tipped or not. Sitting still for the whole attempt was then worth more than any tip shorter than about 4 seconds, and all four learning methods settled for sitting still. Now there are no points for just staying in the chair. People fall into the same trap when a reward pays for something other than the goal; a classic essay on it is Steven Kerr's "On the folly of rewarding A, while hoping for B" (1975, [reprinted 1995](https://doi.org/10.5465/ame.1995.9503133466)).

## What people may learn from it

An AI is not a student. If the notebook wins here, that does not prove that notebooks help people. What it can do is show clearly *why* a habit helps a learner that has nothing else going for it, and give us a question that is worth testing on ourselves.

## Changes after the start

None so far.
