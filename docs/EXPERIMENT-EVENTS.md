# The other events: each one has its own five

*The rules on this page were written on 2026-12-24, after the pilot runs and before the qualifiers began. The rules for the chair are in [EXPERIMENT.md](EXPERIMENT.md) and stay as they are.*

Different sports suit different kinds of training. So every event compares the five ways of practising that suit **that event** best, and every event has a qualifier of its own to find them.

## What is different from the chair

The other events have several levels, from easy to hard. An AI starts at level 1. When it passes the exam of a level (80 of 100 new starts), it goes on to the next level and keeps everything it has learned. For every level it gets the same number of hours. When they are used up, its climb is over.

**Which of two AIs is better?** The one that got to a higher level. At the same level, the one that needed fewer hours of practice in total to get there. Two that have not learned level 1 are equal.

## Started again on 2026-12-24

A few hours after the qualifiers had begun, we saw that the figures were stronger than people when they move fast ([D-077](DECISIONS.md)). We corrected the body and started both qualifiers again. **The rules, the candidates, the numbers of the AIs and the hours are the same as before.** The first start of back to back stays public in the branch `results/backs-qualifier`, but it does not count. When we started again, 7 of its 18 AIs had finished. The numbers from the pilot runs on this page also come from the old body, so we do not know yet whether the hours are enough for the new one.

## The qualifier

- The six candidates are the same as for the chair: ES, GRPO, PPO, TD3, SAC and MBPO.
- Three new AIs for each (numbers 201 to 203). The AIs of the pilot runs do not take part.
- Every AI meets all AIs of the other candidates, 15 of them, by the rule above. The better one gets a point, equal ones get half a point each. The points of the three AIs are added up, so a candidate can get up to 45. **The five with the most points go to the final.** If two have the same number, the one whose best AI is better goes first.
- Settings do not change between the qualifier and the final. *One exception, written down on 2026-12-25, before the final of the three-legged race began: its sling follows the repaired rule ([D-105](DECISIONS.md), [D-106](DECISIONS.md)).*

## The final

- Everybody starts from zero again, with new numbers (1 to 5), and with the same hours as in the qualifier. Pure luck takes part as the control group.
- The questions are the ones of the chair (H1 to H5), as far as both ways of practising are in this final. That way we see whether an answer from the chair is also true somewhere else.
- Two rooms are called different only if the AIs of one room are better in at least 23 of the 25 pairs. Everything else is "no clear difference".
- We report every AI, also the ones that fail.

## Back to back

Two people sit on the floor, back against back with linked elbows, and get up together. Both use the same brain, but each sees only what that person feels.

| Level | Goal |
|---|---|
| 1 | both bottoms at least 15 cm off the floor for 1 second |
| 2 | both standing upright for 3 seconds |
| 3 | the same, when one weighs 54 kg and the other 66 kg |

**36 hours for every level.** In the pilot runs with 24 hours, PPO got to level 3 after 20 hours in total. TD3 and SAC learned level 1 in half an hour, by jumping up together. Standing still for three seconds was much harder for them: their best tests at level 2 were 15 and 13 of 20.

Controls ([D-072](DECISIONS.md)): when the partner is taken away, nobody gets up. When the elastic of the linked elbows is switched off, everybody still does.

## Three-legged race

Two people, side by side, with their inner legs tied together. Both use the same brain.

| Level | Goal |
|---|---|
| 1 | stand for 5 seconds |
| 2 | ten steps on the spot, in time with each other |
| 3 | walk 5 m within 15 seconds |
| 4 | walk 10 m within 25 seconds |
| 5 | the race: 10 m within 15 seconds |

While they practise, a sling carries part of their weight, less and less until it carries nothing. In tests there is never a sling.

**60 hours for every level.** In the pilot runs PPO needed up to 39 hours for level 2, the hardest one. Both PPO pairs got through all five levels, after 81 and 84 hours in total. ES, TD3 and SAC learned to stand and did not learn to step in the time they had.

## Hopping duel and log rolling: who may fight

*Written on 2026-12-24, when all AIs of `duel-basics-2` and `roll-basics-2` were still waiting in the queue.*

- **First the basics, alone.** Four levels each, 48 hours for every level, two AIs (111 and 112) for every way of practising. Whoever passes the exam of level 4, at least 80 of 100 new starts, may fight.
- **The exam may be repeated,** so a pass can be a little lucky. That is why every graduate is tested again on 200 starts that were never used before. We publish that number too. It does not decide anything.
- **The five of the hopping duel** are PPO, SAC, TD3, GRPO and MBPO. ES dropped out in the first round: neither of its two AIs learned to stand on one foot in 48 hours.
- **The five of log rolling** are chosen among all six by the rule for the climb above: every AI meets the ten AIs of the other candidates, the better one gets a point, and the candidate with the fewest points drops out.
- **Then the duels,** with the same number of hours for all graduates.
- **No graduate, no place in the league.** A way of practising without a graduate is named on the page as one that did not pass the basics. Then the league has fewer rooms: ten for five ways, six for four, three for three. We do not lower the bar, and we do not fill the empty place with a second AI of another way.
- **If fewer than three ways have a graduate,** the settings of the basics may be changed one last time (round 3 of 3), for everybody.
- **Added on 2026-12-25: the hopping duel is in this case.** In round 2 only PPO has graduates, and at most MBPO can still follow. So round 3 begins (`duel-basics-3`): the same five ways of practising, three AIs each (numbers 121 to 123), 48 hours for every level, and points for a mark that are only safe after half a second on your foot ([D-101](DECISIONS.md)). Only graduates of round 3 play in the league, because everybody in it should have learned with the same settings.
- **Added on 2026-12-25, too: a fourth round for SAC, TD3 and MBPO** (`duel-basics-4`, numbers 131 to 133, the same hours). We found that a fault in our own program took the sling away from these three too early ([D-105](DECISIONS.md)). For PPO and GRPO the repaired rule is exactly the old one, so they do not practise again. For SAC, TD3 and MBPO only the fourth round counts, whatever still happens in the third ([D-106](DECISIONS.md)).
- **Added on 2026-12-27, before anybody has practised in either: one more try for both duels, agreed with the user** ([D-124](DECISIONS.md)).
  - *Hopping* (`duel-battles-4`): SAC 131 to 133 and TD3 131 and 132 learn level 4 again from the end of level 3, now without the sling, because it had made them forget how to hop ([D-122](DECISIONS.md)). 48 hours, and 24 hours of matches for whoever passes. Those who pass play in the league together with PPO 121 to 123.
  - *The log* (`roll-battles-3`): a fifth level, half of the tries on a free log and half on one with a motor, 48 hours, and then 24 hours of matches from the beginning. Only the fighters of this round play in the new league. The first league stays public.
- The graduates of the first round (PPO 101 and 102) only try out the settings of the duels. They do not play in the league.

## Hopping duel and log rolling: the league

*Written on 2026-12-24, before anybody had practised a duel. The same rules hold for log rolling.*

In a duel there is no level to reach, because the opponent gets better too. So the best way of practising is found in a league.

- **Who plays.** One AI for every way of practising, always its newest brain. If a way has several AIs, they first play against each other by the same rules, with other starts, and the one with the most points plays for it.
- **Every two have a room of their own.** Five AIs make ten pairs, so there are ten rooms.
- **100 matches in every room**, 50 from each side. All rooms have the same 100 starts, which nobody has met in practice or in a test.
- **A match lasts up to 60 seconds.** After that it is a draw. *Added on 2026-12-25, before any league had been played: the spec had 20 seconds for hopping and 30 for the log, but most matches between equals ended that way ([D-110](DECISIONS.md), [D-111](DECISIONS.md)). The fighters on the log practised with 30 seconds, all of them.*
- **The table.** A win is one point, a draw half a point. Whoever has the most points is first.
- **Is the first one really the best?** We only say so if its lead over everybody else is larger than the margin of error of that lead (95%). Among five equally strong players this happens in fewer than 5 of 100 leagues; `tests/league.test.ts` repeats that 400 times. Otherwise we name those whose distance could be chance.
- **Pure luck is not a player.** Everybody also meets the untrained brain 100 times. These matches give no points; they only show what 1000 points of strength mean.
- **Did the matches help?** Every AI that has fought, also one that does not play for its way, meets itself as it was before its first match, 100 times. With more than 60 points it has become stronger, with fewer than 40 weaker, and in between we say that there is no clear difference. Two equally strong brains leave that range in fewer than 5 of 100 cases. These matches give no points either. *Added on 2026-12-26, before any league had been played, but after a first look at three of the five fighters on the log ([D-114](DECISIONS.md)).*
- **Did they come prepared?** On the log, a match is like level 3 of the basics, but the last level before it has a motor. So the page also shows how many of 100 new tries everybody could still stay on the free log alone, right before the first match. *Added on 2026-12-26, after the first league on the log: that league was decided by it ([D-115](DECISIONS.md)).*
- **What it does not show.** The league finds the strongest AI. One AI for each way is not enough to say that the way itself is better.

## Results

*As of 28 December 2026. The reasons and all details are in [DECISIONS.md](DECISIONS.md).*

**The qualifiers.** Every way of practising has three AIs, and 45 points are possible.

| | PPO | SAC | TD3 | MBPO | GRPO | ES | Drops out |
|---|---|---|---|---|---|---|---|
| Back to back ([D-100](DECISIONS.md)) | 14 | 44 | 37 | 6 | 12 | 22 | MBPO |
| Three-legged race ([D-107](DECISIONS.md)) | 45 | 32 | 16 | 27 | 8 | 7 | ES |

The race qualifier ended with three MBPO teams at level 2, before they had used up their hours. That changes nothing about the five.

**The basics on the log** ([D-118](DECISIONS.md)). Every way has two AIs, and 20 points are possible: PPO, SAC and TD3 16 each, MBPO 6, ES and GRPO 3 each. ES and GRPO share the last place, and our rule cannot separate them, because none of their four AIs passed even one level. That does not touch the league, where only graduates play. The two AIs of MBPO have had the rest of their 48 hours since then, and neither of them has passed.

**The first league on the log** ([D-115](DECISIONS.md)). PPO 112 won all 200 matches, TD3 111 got 98.5 points of 200 and SAC 111 1.5. But SAC and TD3 had almost forgotten the free log before their first match, because they had practised with a motor last. So this league shows who is the strongest now, not which way of practising learns to fight best.

**The second league on the log** ([D-128](DECISIONS.md)). All five passed the new level 5 and were still able to stand on the free log before their first match (82 to 100 of 100 tries). PPO 111 won all 200 matches, SAC 111 got 84 points of 200 and TD3 111 16. ES, GRPO and MBPO have no graduate.

**The hopping league** ([D-129](DECISIONS.md)). Without the sling SAC 131 passed level 4 after 28.8 hours, SAC 132 and 133 and TD3 131 and 132 did not. So there are two players: PPO 121 beat SAC 131 with 84 : 9 and 7 draws.

**Did the matches help?** ([D-130](DECISIONS.md)) By our rule all five PPO fighters became stronger, and all four of SAC and TD3 weaker. The four had nearly lost the basics by the end. We do not know why.

**The final of back to back** ([D-117](DECISIONS.md)). PPO, TD3 and SAC are clearly better than pure luck (25 of 25 pairs each), ES (22.5) and GRPO (15) are not. H2, H3 and H5: no clear difference (15, 18 and 20 of 25 pairs, 23 are needed). Five of 30 teams learned all three levels: SAC 1, SAC 3, TD3 4, PPO 1 and PPO 4.

**The final of the race** ([D-131](DECISIONS.md)). All five ways of practising are clearly better than pure luck (25 of 25 pairs each). H3: PPO is clearly better than SAC (25 of 25). H4: SAC is clearly better than MBPO (25 of 25). H5: no clear difference between SAC and TD3 (21 of 25, 23 are needed). All five PPO teams learned all five levels, two of SAC and one of TD3 learned two, everybody else one.

**How the answers are found.** `RUNS=runs/backs-final-human node scripts/compare.ts` answers the questions by the rules above, and the page shows an answer only when all AIs that belong to the question have finished. H4 cannot be asked in back to back, because MBPO is not in that final, and H2 not in the race, because ES is not in it. We wrote this program when 25 of the 30 AIs of back to back had finished. It only counts pairs, as the rules above say.
