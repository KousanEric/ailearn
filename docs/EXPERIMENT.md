# The experiment: which way of practising works best?

*Written before the official runs start. Changes after that are listed at the end, with the date and the reason.*

## The question

Everybody practises: a sport, an instrument, maths. But there are different ways to do it. You can just try again and again. You can listen to a coach. You can keep a notebook and go back to old mistakes.

Computers can practise in all of these ways, and with computers we can do something that is impossible with people: give every learner exactly the same body, the same task, the same first brain and the same number of hours, and change **only the way of practising**.

**Task:** sit on a chair, tip it back 12° or more, and hold it there for 10 unbroken seconds. (In a simulation. Please do not try this yourself.)

## Six rooms

| Room | In plain words | Known as | What it can use to learn |
|---|---|---|---|
| 1 | Pure luck | control group | nothing: 64 new random brains every round, the luckiest is kept |
| 2 | Keep what worked | ES, Evolution Strategies | the total score of every whole try |
| 3 | Repeat what helped | REINFORCE | which movements were followed by a good score |
| 4 | Compare with others | GRPO, Group Relative Policy Optimization | how a try compares with 7 others from the same start |
| 5 | With a coach | PPO, Proximal Policy Optimization | a coach that predicts how well every moment will go |
| 6 | With a notebook | SAC, Soft Actor-Critic | two coaches, and every old moment, studied again and again |

Room 1 is the control group. A way of practising that does no better than pure luck has not taught anything.

## What is the same in every room

- The body, the chair, the physics and the judge.
- The score for every moment (still going, chair tipped, balance, no jerky movements, little effort).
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
- **H2.** Judging single movements (rooms 3 to 6) needs less practice than judging only whole tries (room 2).
- **H3.** A coach (room 5) needs less practice than no coach (rooms 3 and 4).
- **H4.** The notebook (room 6) needs the least practice, because nothing is used only once, but the most computing time.

## How we decide

- Two rooms are called different only if the AIs of one room are better in at least 23 of the 25 possible pairs (one AI from each room; a tie counts half). By pure chance alone, 5 against 5 look that different in only about 3 of 100 cases. Otherwise we say "no clear difference".
- Only the comparisons needed for H1 to H4 count as results. Whoever compares everything with everything will always find something by chance, so any other difference is called a hint.
- We report every AI, also the ones that fail.
- With 5 AIs per room and one task, the result is about **this task, with these settings**. It does not show that one method is better in general.

## Settings

Every algorithm uses the settings its inventors or common textbooks recommend. Pilot runs with other seeds (101 and up) may be used to fix faults, at most three rounds for each algorithm. After that, nothing is changed. The pilot AIs are not part of the result.

## What people may learn from it

An AI is not a student. If the notebook wins here, that does not prove that notebooks help people. What it can do is show clearly *why* a habit helps a learner that has nothing else going for it, and give us a question that is worth testing on ourselves.

## Changes after the start

None so far.
