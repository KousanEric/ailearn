# Decisions

What was decided, why, and the numbers behind it. Measured on a 2017 dual-core i5-7360U unless noted.

## Phase 0: is it possible? (2026-12-23)

**D-001 The person has 11 joints, left and right independent.**
Waist 1; hips, knees, ankles, shoulders and elbows 2 each. With 6 free directions each for the person and the chair that makes 23 degrees of freedom. The brain first moves left and right together (6 outputs) and may use them separately later.

**D-002 Trunk and head follow Winter's body-measurement tables.**
The spec gives the trunk as 49.7 % of body mass. It is split at the waist into pelvis 14.2 % and chest plus belly 35.5 %. Hand length, ankle height and hip-to-shoulder distance come from the same tables.

**D-003 Forearm and hand are one rigid part.** The spec has no wrist.

**D-004 Friction uses the elliptic cone with impratio = 100.**
With the default settings the pelvis crept forward while sitting still (about 22 mm in 10 s in the first pose). This setting keeps it near 1 mm with no clear loss of speed.

**D-005 The person sits with the toes down and the heels slightly up.**
Without shoes, a 1.70 m person is a little short for a 0.46 m seat. Forcing the feet flat left them hanging in the air.

**D-006 Every attempt starts with 0.5 s of settling that does not count.**
Changing joint angles by up to 3 degrees directly would push the feet into the floor. Instead the person moves from the normal pose into the changed one. These steps count as simulated time, not as part of the result.

**D-007 Our own random numbers and maths (src/sim/det.ts).**
The same checkpoint with the same seed must give the same result. The browser's random numbers cannot be seeded, and its tanh, log and cos may differ in the last digits.

**D-008 Contact sensors do not report overlap.**
In net-force mode the distance is always 0, which first gave a false "0.00 mm overlap". Overlap is now measured from real contact points, in checks only.

**D-009 The balance angle is about 16 degrees.**
Sitting, the centre of mass is 0.197 m in front of the back legs and 0.681 m high. Geometry gives 16.1 degrees; dropping the simulated chair from different angles gives 16.4. The spec guessed 18.

## Phase 1: can it learn? (2026-12-23)

**D-010 Staying in the attempt must always pay.**
First try (alive 0.2 per second, jerk 0.05 per step): attempts lasted about 0.3 s and by generation 16 nothing had improved. The jerk penalty (-0.070) was larger than the reward for staying alive (+0.057), so failing quickly was the best plan. Now all parts are per second of simulated time and alive (1.0) outweighs the penalties.

**D-011 First pilot: it learns. Success is not a straight line.**
Seed 1: 0/20 up to generation 60, then 7, 3, 20 and 19 of 20 at generations 70 to 100, and 89/100 on new seeds. It was used to look for loopholes, and is not one of the official runs.

**D-012 How the pilot does it.**
It leans back, holds the front edge of the seat between thighs and calves, and taps the floor with its toes about a third of the time, keeping the chair near 13 degrees. All floor forces add up to about 637 N, exactly the weight of person and chair, so nothing hidden holds the chair up. Level 1 allows feet on the floor, so this counts. It is not two-point balance: that is level 2.

**D-013 Bodies may not pass through each other.**
The pilot started by stamping its feet 22.6 mm into the floor. The floor is now stiffer (solref 0.01) and an overlap deeper than 10 mm makes the attempt invalid. Stiffening solimp as well was tried and rejected: only 14 of 20 seeds then sat still, against 10 of 10 with solref alone.

**D-014 Every run stores a fingerprint of the physics and rules.**
The page refuses to show a brain in a world it was not trained in.

**D-015 Six rooms, one way of learning each (asked for by the user, at least five).**
Steady, Explorer, Learns from mistakes, Copies the best, Wild then careful, and a control room that does not learn. All share the same body, brain size, first brains, scoring, 64 tries per generation, tests, exam and 33 hours of simulated practice. Only `src/train/strategies.ts` differs. Three AIs per room to begin with.

**D-016 Fair turns.** The AI with the least practice always goes next, so rooms are compared after equal practice time, not equal generations. An AI stops when it passes the exam (80 of 100 new starts) or has used its 33 hours.

**D-017 The control room answers "does learning matter?"**
It draws 64 new random brains every round and keeps the luckiest one. If the other rooms do no better than this, they have not learned anything.

**D-018 Three AIs per room are not enough to name a best strategy.** The page says so. A comparison needs at least five per room; `--per-room 5` adds them later without repeating work.

**D-019 The rooms page plays movements stored by the trainer.**
Simulating 18 AIs again in the browser took processor time away from training. The page draws 30 pictures a second at reduced resolution for the same reason. The close-up page still simulates its one AI live.

**D-020 Level 1 now needs a real tip: 12 degrees or more, for 10 unbroken seconds (asked for by the user).**
The spec's rule, front legs 3 cm up, is only about 4 degrees. The best AI so far (Room 3, AI 2: 17 of 20 at generation 30) typically held the chair near 9 degrees, and Room 4, AI 1 hovered right on the 3 cm line. The balance point is near 16 degrees and the first pilot held 13, so 12 is demanding but known to be possible. The score for tipping now grows until 13 degrees, a little past the goal.

**D-021 All 18 AIs start again from generation 0.** They had about 2 hours of practice each towards the old goal. Mixing two goals in one curve would make the numbers meaningless. The old runs are kept in runs/rooms-3cm-goal and are not shown.

**D-022 One learner for Node and the browser.**
`src/train/learner.ts` knows nothing about files, threads or pages. The Node trainer and the browser trainer only supply workers and storage. Checked: after the change, the brains of Steady, Explorer and Pure luck at generations 0 and 10 were identical, byte for byte, to those of the old trainer.

**D-023 The same seed is offered to every visitor (seed 1).**
Training is deterministic, so a visitor who trains long enough should get exactly the AI we trained. Another seed can be chosen under Advanced.

**D-024 The page only hears about work that is already stored.**
Brain, log rows and tested checkpoint are written to IndexedDB in one transaction, then the numbers change. A refresh can therefore never show a number that has no brain behind it. Pausing throws away the unfinished generation and does it again later, with the same result.

**D-025 One tab per AI.** A browser lock stops two tabs from training the same AI and overwriting each other.

**D-026 The figure and its numbers travel as one object.**
`src/ui/player.ts` keeps the checkpoint together with the movement it produced, so the page cannot show one brain with the numbers of another.

**D-027 After an error, all training workers are replaced.**
If one worker fails, the others may still be computing. Their late answers would have been taken for the answers to new jobs and quietly spoiled the learning, so the whole group is dismissed first.

**D-028 "Not started" is only shown once the figure is there.**
On a slow computer the page looked finished while the physics engine was still loading. Until the figure can be shown, the page says "Loading" and the start button is off.

**D-029 On phones, all small print is in the strip at the bottom.** It used to cover the chair's legs. The figure now stands above the strip, and moves aside when the Advanced panel opens.

**D-030 The rooms now compare real learning algorithms (asked for by the user).**
The six rooms before this were all one family, evolution strategies, with small variations. After about 5.4 hours of practice each, none of the 18 AIs held the 12° tip for more than 2.3 seconds. They are kept in runs/rooms-es-12deg. Giving them names such as PPO or SAC would have been false, so those algorithms were written from scratch and every AI starts again.

**D-031 Five ways of practising and one control group, not more.**
Each room answers one question that anybody can understand, and each gives the learner a little more help than the one before. TD3 was written and then left out: it differs from SAC only in details that no visitor would see. The first name of every room is in plain words; the expert name stands beside it in small print.

**D-032 The rules were written before the runs.** See docs/EXPERIMENT.md: what is equal, what is measured, what counts as a difference, and what we expect.

**D-033 Tests come after equal practice, not after equal generations.**
One round means 64 tries for ES but 5 seconds of practice for SAC, so "generation 100" says nothing across rooms. Everybody is tested after every 15 simulated minutes.

**D-034 The theme.** Cosmo Hacks 2026 asks for "Tech for Student & Community Life". The project asks a question every student has, "What is the best way to practise?", and answers it with an experiment that anybody can watch and repeat in a browser.

**D-035 Pilot, round 1 (seed 101): smaller first variations for REINFORCE, GRPO and PPO.**
With variations of 0.4 (40% of a joint's way, 50 times a second) an attempt lasted about half a second: the figure shook itself off the seat or stamped through the floor. In tests, without variations, the same brains sat still for 14 seconds. The first size is now 0.15. SAC decides on its own size and was already lasting 6.8 seconds per attempt after 0.2 hours. SAC now practises for 5 seconds between study sessions instead of 20.

**D-036 Five rooms, none of them alike by accident (asked for by the user).**
REINFORCE, GRPO and PPO are close relatives. REINFORCE is out: its idea is contained in the other two. GRPO and PPO stay, but as twins: same tries, same starts, same steps, same settings, and an automatic test that both make the same practice plan. The only difference is who judges, so the comparison has a clear answer. Before this, they also differed in the amount of practice per round and in how often a round was studied, and nobody could have said what caused a difference.

**D-037 The twins practise in groups of 8 tries from the same start.**
GRPO needs that to compare. PPO does not, but does it too, to be a true twin. The number of starts (2 to 16) follows the length of the tries, so a round stays at about 80 seconds of practice as long as tries are short.

**D-038 What makes a room different is written under that room, not in a separate box (asked for by the user).**

**D-039 The small test task was unfair and too short.**
Every algorithm must learn a small task with a known answer before it may touch the chair. In that task some moments were much harder than others, which drowned the coach's judgement in luck, and SAC was stopped before it had even begun to learn. Now all moments are equally hard, tries are short, and SAC gets its random warm-up plus real learning rounds.

**D-040 The skeleton is grown, not modelled.**
Every bone is a formula ("how far is this point from the surface?"), and neighbouring shapes melt into each other, which gives joints that look like joints. `scripts/bones` turns the formulas into triangles and stores them in public/skeleton.bin (2.5 MB, close-up and crowd version). The gaps between bones are darker because the same formulas say how closed-in a point is. No model was downloaded, so there is no licence to check.

**D-041 The picture follows the physics, not the other way round.** Seat, backrest, legs, soles, sitting bones and spine are where the physics has its simple shapes. Only decoration was added (rails under the seat, rubber feet, rivets), and it touches nobody.

**D-042 One lamp with a slide is the sun.** A distant spotlight with a drawing of tall windows in front of it gives window light on the floor, the wall and the figure, all matching. All surfaces are drawn by the program when the page starts.

**D-043 This computer's graphics driver crashes under load.** Three restarts in one day, two with a crash report from the display system. Screenshots are now drawn by the processor, one page at a time. The trainer saves every five minutes instead of only at tests.

**D-044 Phase 3 started while level 1 was still being learned (asked for by the user).** The original rule was "learning first, pictures second". The training runs in the background either way. Nothing is published before an AI has really learned the task.

**D-045 The heavy sums run in a small WebAssembly program (kernel/kernel.ts).**
SAC needed about 25 minutes of computing for one hour of practice, so five AIs would have needed days. The kernel computes 8 rows side by side and is about 10 times faster than the old code on the three networks used here; both gave the same numbers up to about 0.01%. It uses no "relaxed" instructions, so all browsers get identical results. It counts with single precision (about 7 digits). Weights and the learning state are still kept with full precision.

**D-046 Pilot, round 3 for PPO: the coach sees scores ten times larger.**
A moment is worth at most 0.08 points. The coach's own errors were about as large, so its praise was partly noise. SAC's coaches had always seen the scores times ten. With the same scale, PPO got 38% closer to perfect in 60 rounds of the small test task instead of 16%.

**D-047 "Then and now": one AI at up to five stages of its training, side by side.**
All five start from the same position at the same moment and are simulated just now. The floor in front of each figure says which generation it is and how well that generation did in its 20 tests. On phones there are three.

**D-048 The battery guard.** This laptop runs on a 30 W charger and needs up to 61 W, so long training empties the battery although it is plugged in. `scripts/guard.ts` lets the trainer work for a part of every four seconds. Once a minute that part grows if the battery is charging and shrinks if it is being emptied. Below 30% training rests completely, because the old battery once fell from 24% to 2% within a minute. Resting changes no result: the same brain comes out, only later. The computing time in the log is the processor time really used, without the rests.

**D-049 No more points for just staying in the chair. All five rooms, same change.**
In the pilot every method ended up sitting still for the full 14 seconds. The scoring was to blame, not the methods:

| | Old score |
|---|---|
| Sitting still for 14 s | about 15 (14 for staying in the game, 2 for balance, minus 1 for small movements) |
| Tipped | about 4 per second at most |

So a tip only paid off if it lasted about 4 seconds. A beginner's first tips last about 1 second, and every one of them was punished. All methods learned the same lesson: do not risk anything. Now staying in the game is worth 0 points. Sitting still is worth about 1 to 2, and a tip pays off after about half a second. Falling still costs all the points that could have followed.
This changes the task, not a method, so the settings of all rooms stay as they were. The pilot starts again from zero (runs/pilot-c); the old one is kept in runs/pilot-b.

**D-050 Level 3: a finger pokes the chest twice, while the chair is held.**
The clock for the pushes is the hold itself: one between 2 and 4 seconds, one between 6 and 8. So nobody can hold the chair for 10 seconds without getting both, and nobody can sit the pushes out first. Each lasts 0.1 seconds with 15 to 30 newtons, forwards or backwards, about as hard as pressing a stiff doorbell. If the hold breaks, the next one gets them again. The strength may be changed once we see an AI at level 2; after level 3 training starts, it stays.
Ways of practising no longer know which level they practise: the task is handed to them. For level 1 nothing changes.

**D-051 The AIs are trained on GitHub's computers, and an experiment starts by publishing its plan (approved by the user).**
The laptop's charger is too weak for days of training. GitHub lends computers to public projects for free, one for each AI. A run starts when a new file is pushed to `experiments/`, so everybody can see what was going to be tried before the result was known, also when it fails. Logs and brains go to a public branch of their own. Our own sine, exponential and random numbers (D-007) are what makes this fair: the same seed must give the same brain on their computers and on ours. The first run checks exactly that.

**D-052 The website is built from the public results, and only a person can publish it.**
`npm run site` packs one set of results together with the pages. On GitHub the same happens in the recipe "Publish the website", which starts only by hand. The results are fetched from their public branch, so nobody can slip in numbers that did not come out of a training.

**D-053 An AI that has learned a level goes on to the next one by itself.**
It keeps its brain. Whatever only made sense under the old rules is forgotten: the pages in the notebook (they carry the old points) and the size of the variations (after a level they are tiny, and something new has to be found). Its hours start at zero for every level. The comparison of the rooms is about level 1 only.

**D-054 Every event compares the five ways of practising that suit it best (asked for by the user), found by a qualifier.**
Two candidates were added for the chair. TD3 is the careful cousin of SAC. MBPO learns to predict the world and practises in its imagination too. That is a new idea in the building, and athletes know it as mental training. GRPO was made for language models and has not learned anything in 24 hours of the pilot, so it may be the one that has to go. The rule for the qualifier was written down before TD3 and MBPO had started. SAC, TD3 and MBPO share one notebook (`book.ts`); after moving it there, SAC still gave exactly the same brain as in the cloud pilot.

**D-055 "Whole class": 36 practice tries of one brain at once.**
The tests show what an AI can do. This view shows how it practises: 36 tries with all the variation that makes them different. Nothing was recorded for it. The brain, the way it varies and the random numbers are known, so the page does the same tries again; `tests/classroom.test.ts` compares them with the tries the AI really learned from, down to the last digit. ES and pure luck show 36 of the 64 brains of the next round. GRPO and PPO show six starts, tried six times each, one start per row. The notebook methods practise only a few tries per round, so their class continues where that round ended. Every checkpoint now also stores how the AI varied its movements; AIs trained before this cannot show a class (except ES and luck, which do not need it). The five best change to an orange cloth when the last one has finished, because only then it is known who they are.
The page also draws fewer pixels when a computer cannot keep up (below 28 pictures a second).

**D-056 "Back to back" (5A) uses the same trainer, the same algorithms and the same size of brain as the chair.**
The spec planned Python and a WebSocket for the pair events. The trainer here already runs the same MuJoCo in the browser, on this laptop and on GitHub's computers with identical results, so a second one would only add ways to be different. An event is now a physics model, a judge and one class that plays an attempt (`src/sim/events.ts`). Everything else is shared, and the chair still learns exactly as before: ES, GRPO, SAC and TD3 gave the same files as in the cloud pilot, byte for byte.
Both people have a brain of their own that sees only its own body, the push in the back, the pull at the elbows and where the partner is. Both brains are copies of the same one, as the spec allows for partners of the same kind. The score is shared.

**D-057 The body for pair events: 23 joints, own file, chair untouched.**
Same size, weights and strength as in the chair event. Waist, hips, knees and ankles bend a little further, because nobody can sit on the floor with flat feet otherwise. The pelvis is rolled back 22 degrees while sitting, as in real people. For standing up, the brain moves the joints that bend forwards and backwards, left and right alike; the sideways and turning joints hold their position. Later events will use them.

**D-058 Checked before training: it can be done, but only together.**
A written-down movement gets both up with at most 90 N·m at hips and knees, and the feet hold with a friction of 0.6. With 60% of the strength it fails, and one person alone does not leave the floor (`tests/backs.test.ts`).
Contact: the exact friction cone with sparse sums runs at 7,200 steps per second on this laptop. A pyramidal cone would be 15% faster, but the feet of two people leaning on each other would creep 14 cm in 6 seconds instead of 0.4 mm.

**D-059 Rules of "back to back" that the spec left open.**
The attempt also ends when one hip is 25 cm higher than the other (nobody may be pulled up), when a trunk leans more than 60 degrees in any direction, and when an elbow link carries more than 250 N on average over a tenth of a second. Judged by single moments, the first random movements tore the arms apart within 0.1 s, and nothing could be learned from that. Linked shoulders and elbows can only move 15 degrees.
Points: every reward is multiplied by the height of the lower one of the two, so that sitting together earns nothing (the lesson of D-049).

**D-060 "Back to back": the first tries must not cost more than they earn.**
In a first trial of half an hour, three AIs found the same way out: a wild kick that ended the attempt at once. Every movement cost points (jerk) and nothing they could do earned any, so failing fast was the best plan. Three changes. Points begin before anybody has left the floor, for the weight that the bottom no longer carries; this is averaged over every physics step, so hopping does not help. Jerk costs less. Being in the attempt earns a little (0.2 per second, against 4.7 for standing). A hard stamp also counted as "passing through the floor" at 1.5 cm; the limit is now 4 cm.

**D-061 Every event has its own size of brain, and everything that depends on it grows along.**
Sitting events keep 38 numbers in, 32 and 32 cells, 11 numbers out. Walking needs more: 78 in, 64 and 64 cells, 16 out. A round of practice (PPO, GRPO) and a portion of old memories (SAC, TD3, MBPO) grow with the square of the width, so a brain twice as wide learns from four times as much. For the chair nothing changes: all six methods gave the same files as in the cloud pilot, byte for byte.

**D-062 The three-legged race (5B): one brain for both sides.**
A runs on the left with the right leg tied, B on the right with the left leg tied. A brain does not know "left" and "right", only "free leg" and "tied leg", "towards the partner" and "away". So B is a mirrored A, and one brain can learn from both. Each of the two sees only its own body, where the partner is and how the partner leans, the pull of the band, and a shared "one, two" like the one that real pairs call out. Nothing else is given: no example of walking, no recorded movement.
The band is a slightly elastic link between the two shins, 10 cm above the ankles. The arms next to each other lie over the partner's shoulders, held there by their own muscles.

**D-063 The sling helps only in practice, and the AI has to earn every step without it.**
At the start of its practice an overhead sling carries 60% of everybody's weight. It pulls straight up between the shoulders. As soon as a round of practice reaches 75% of the goal on average, it carries 5 points less, down to nothing, and never more again. Every way of practising gets the same rule. All tests and exams are without a sling, so an attempt with help can never count as a success.

**D-064 Rules of the race that the spec left open.**
| | |
|---|---|
| Upright | trunk within 30 degrees, hips at least 65 cm high |
| No dragging | nobody more than 40 cm ahead of the other |
| No jumping | nobody with both feet in the air for more than 0.1 s; 0.25 s in the race, because running needs it |
| No sliding | a foot that touches the floor may slide 10 cm at most before it is lifted; rolling from heel to toe is no sliding |
| Lane | 1.22 m wide, as on a real track |
| Band | tears at 400 N, averaged over a tenth of a second |
| Finish | the hips of the one behind count, and both must still be on their feet half a second later, so nobody can dive over the line |
| Steps on the spot | ten in turn, both partners together, soles at least 4 cm high, never more than 50 cm away |
Time limits: 5 m in 15 s, 10 m in 25 s, and in the race 10 m in 15 s.

**D-065 In the cloud, one AI now uses all four processors of its computer.**
Trying things out is spread over helper threads. The results are put back in order before anybody learns from them, so the number of threads never changes the brain (checked with GRPO: same files as before).

**D-066 The race, first pilot: standing was learned, the beat was broken.**
With PPO a pair learned to stand after 3.6 hours of practice: 100 of 100 new starts, without the sling. Level 2 was worthless: the sine function used here is only made for small angles, and the "one, two" fed it ever larger ones, so scores had 18 digits. Now angles are reduced to an eighth of a turn first, the function refuses anything too big, and tests check the beat over a whole attempt and compare standing still with stepping. Level 1 has no beat, so its result stands.
Two settings changed at the same time. PPO and GRPO begin with variations of 30% instead of 15% in this event, because full movements are smaller here. On the spot, "the right speed" is worth less and stepping more: standing still already has the right speed.

**D-067 Pictures are taken on GitHub's computers too.**
Drawing without a graphics chip takes minutes on this laptop when it is busy. `pictures.yml` builds the page from the public results and photographs it, whenever the branch `pictures-wanted` is pushed.

**D-068 The track on screen.**
The race is run on tape on the gym floor: a lane of 1.22 m, a mark every metre, 10 m from line to line. The camera goes along with the runners. "Then and now" puts every stage of the training in its own lane. The band is drawn between the two real shins, and in the class the ropes of the sling are visible, together with how much weight they carry. Before this, the page could stay on "Loading" for ever when the skeleton arrived later than the first attempt, and the published rooms page asked for its results at the wrong address. Both are fixed.

**D-069 The five finalists for the chair: ES, PPO, TD3, SAC and MBPO.**
GRPO is out: none of its three AIs passed one test in 24 hours of practice. The rule for this was written down before the qualifier began. The four AIs that were still practising could only change the order. The questions changed with the finalists. New are "does it help to practise in your head?" (MBPO against SAC) and "many ways, or one early?" (SAC against TD3); "a coach for every step" is now compared with looking only at the score (PPO against ES), because the twin of PPO is gone. That is nine planned comparisons instead of seven, so the chance that one of them fools us is about 1 in 4 instead of 1 in 5, and EXPERIMENT.md says so.
Every AI of the final gets 36 hours instead of 24. In the qualifier one AI needed 23.5 hours, so 24 would cut off some that are nearly there.

**D-070 The page shows the five best ways of practising. Pure luck is a dashed line, not a room.**
Pure luck never learns anything, and that is its job: it shows what the others would reach without learning. It still practises in every final, but it no longer takes a room away from the five. It is the dashed grey line in every curve and the last line of the new table "Who is ahead?". That table follows the rule written down before the final: first how many AIs of a room have learned it, then how soon. GRPO stopped after the qualifier.

**D-071 The plan for the events with two opponents.**
The complete description has arrived (`docs/SPEC-pairs.md`). Three things differ from it, agreed on 2026-12-23. The two "personalities" become the five ways of practising, so SAC can meet PPO, and there are no points for being different. The trainer stays the one we have, without Python. Strength is calculated with the Bradley-Terry model instead of Elo, because its result does not depend on the order of the matches; generation 0 always has 1000 points. A graphics card is not needed: physics and small networks run on ordinary processors.

**D-072 Back to back: they really need each other, and the links do not throw them up.**
The control experiments with the brains that learned level 1, each with 100 new starts (`scripts/controls-backs.ts`):
| AI | with a partner | links without a spring | partner taken away |
| --- | --- | --- | --- |
| TD3 | 100 | 100 | 0 |
| SAC | 100 | 100 | 0 |
| ES | 100 | 98 | 0 |
| PPO | 86 | 93 | 0 |

Without a partner nobody kept the bottom off the floor for longer than 0.11 s, although the brain was told that a partner is there and rises with it.
TD3 and SAC do not get up slowly, they jump: TD3 has all four feet off the floor for up to 0.4 s. That is allowed at level 1, and it is real: the muscles did about 1800 J of work, the two bodies gained 1000 J. Levels 2 and 3 ask for three seconds of standing, so a jump is not enough there.

**D-073 Training in the cloud can take several sittings.**
GitHub ends every job after six hours. Until now an AI that needed longer was simply cut off, which is unfair to the ways of practising that compute more. Now every AI has up to four sittings of 320 minutes, and each one goes on from the saved state of the one before. With `"from"` an experiment can also continue the AIs of an earlier run. `two-sittings-check` interrupts a known AI every two minutes: it must become exactly the same brain.

**D-074 A mislabelled sense in the race, kept on purpose.**
Two of the 78 numbers in the race were meant to be the weight on each foot. The sensor reports forces along the axes of the world, so they really are how hard each foot pushes along the track. The physics, the rules and the tests are not affected, and everybody sees the same numbers, so the comparison is fair. PPO learned all five levels with it. (Corrected later the same day, when the race had to start again anyway: D-078.) Changing it now would make those brains useless and cost another round of tuning, so it stays, and the code now says what it is. The hopping duel uses the right number.

**D-075 Pilot results: how far up do they get? (2026-12-24)**
- Three-legged race: both PPO pairs climbed through all five levels, up to 10 m within 15 seconds, after 81 and 84 hours of practice. ES, TD3 and SAC learned to stand (142, 11 and 3.5 hours) and did not learn to step.
- Back to back: PPO got to level 3 (one light, one heavy) after 20 hours. TD3, SAC and ES learned level 1 much sooner and did not learn level 2 within 24 hours.
- Chair: SAC also learned level 2 (feet in the air, 97 of 100) and level 3 (two pushes, 83 of 100), after 25 hours in total. ES and PPO did not learn level 2.
Whoever is quickest at the easy level is not the one who gets furthest. That is why the qualifiers of the other events count levels first ([EXPERIMENT-EVENTS.md](EXPERIMENT-EVENTS.md)). `two-sittings-check` passed: all 18 brains of the interrupted AI are the same as without interruption, byte for byte.

**D-076 The hopping duel, step 1: the ring, the rules and the speed.**
- *Stance.* Calculated, not drawn: both hands close around the ankle to within half a millimetre, the knee points outwards at hip height, the sole is flat and the centre of mass is above the middle of the foot. Standing like this uses 65% of the strength of the hip muscles, the rest less. Without moving, people stay up for 2 to 3 seconds and fall in different directions.
- *Strength.* The limits are the same as in the other events. A search over simple movements found a hop that lands on one foot. (The 13 cm it first reached were too good to be true, see D-077. With human muscles the foot is in the air for 0.16 s, the sole gets 9 cm off the floor, and it still lands standing.)
- *Hands.* Each hand is an elastic link that holds 250 N, averaged over a tenth of a second. Standing and hopping need less than 50 N.
- *What everybody sees.* 74 numbers, all seen from the own hips, with "sideways" counted towards the standing leg. So one brain can stand on either leg and at either end of the ring. Alone, the numbers about the opponent are zero.
- *Loopholes closed, each with a test:* sliding instead of hopping (more than 10 cm in one contact with the floor, except just after a bump), leaning on each other (separated after 2 seconds), bumping with the head (whoever moves the head into the other one loses), hopping so low that nobody would call it a hop, and flying over a mark without landing on it.
- *Speed on this laptop, while it was busy:* 12,300 steps a second alone, 7,200 for a duel; the race ran at 5,300 at the same moment.

**D-077 Human muscles: the faster a joint turns, the weaker the push. (2026-12-24)**
*What was wrong.* A picture of the back-to-back qualifier showed two people more than a metre up in the air. No energy came from nowhere: the muscles did all the work. But they were superhuman. The body had the strength of a real person at rest, and kept all of it at any speed. A joint gave up to 3700 W, and the best squat jump that a search could find was 87 cm. Of 960 students, the women jump 37 ± 11 cm and the men 53 ± 14 cm, with a run-down and an arm swing ([Morassutti and others 2025](https://doi.org/10.2478/bhk-2025-0014)).

*What is right now.* Strength falls with speed as measured on 18 to 25 year olds by [Anderson, Madigan and Nussbaum 2007](https://doi.org/10.1016/j.jbiomech.2007.03.022): stretching hips have half their strength left at 3.2 rad/s, knees at 3.8 rad/s. Holding and braking stay as strong as before. The strength at rest was already right: 170, 180 and 120 N·m for hip, knee and ankle, and the study gives about 170, 160 and 100 for a body of this size. The best squat jump is now 28 cm with the arms still. `tests/muscles.test.ts` checks both jumps. For the trunk, the arms and the sideways movements of the hips the study has no numbers; there we use the ones of the hips and the knees, which is an assumption.

*What it means for the events with two people.* Everything learned before this day was learned with the old muscles. The old brains were tried with the new ones: back to back level 1 still 20 of 20 (TD3), level 3 only 0 of 20 (PPO), the 10 m race only 1 of 6 (PPO). So both qualifiers start again with the same rules, numbers and hours (`backs-qualifier-human`, `race-qualifier-human`). The pilot results in D-072 and D-075 belong to the old muscles.

*What it means for the chair.* Balancing is slow work, but tipping the chair back is not. See [EXPERIMENT.md](EXPERIMENT.md), "Changes after the start".

**D-078 The race: the weight on the feet is the weight on the feet.**
The two numbers described in D-074 now are what they were meant to be. The race starts again because of D-077, so nothing is lost by correcting them.

**D-079 The chair final is run a second time, with human muscles.**
Of the 11 AIs that had learned the task, 7 still pass with human muscles and 4 do not, two of them never. So the person on the chair now has the muscles of D-077 too, and the final starts again under the same rules ([EXPERIMENT.md](EXPERIMENT.md), "The second final"). The first final stays public in the branch `results/chair-final`. With `muscles.tireless` the old figures can still be simulated: they reproduce their old results exactly. The brains of the first final can no longer be watched live on the page, because they belong to another body.

**D-080 The basics of the hopping duel, first pilot.**
Four ways of practising (PPO, SAC, TD3, ES), two AIs each, 48 hours for every level, with the sling from the race. The settings are first guesses. We may change them at most three times (`duel-basics-1` is round 1).

**D-081 How the duels will be practised. (Code and tests only; nobody has practised a duel yet.)**
An AI that has passed the basics fights against its own past: half of the time against its newest brain, 30% against one of the last ten, 20% against an older one (`src/train/strength.ts`). Winning is worth 1, losing -1, a draw -0.1 for both. For the first 12 hours there are also a few points for standing upright and for getting closer; they shrink to nothing. All five ways of practising use the same matches without any change to them. Every simulated hour there is an official test: ten earlier brains, ten matches each, half from each side. All official matches together give one strength for every brain, with a margin of error. Generation 0 has 1000. It is the same untrained brain for every AI: untrained brains are not all equally weak (they win 44% to 57% of their matches against each other), and with one of their own everybody would start from a different zero.

Every official match is written down: both generations, the seed, the places, who won, after how long, why the other one lost, and how it was won. *Knocked*: they touched less than a second before. *Dodged*: the loser's standing foot came at least 0.5 m closer to where the winner had stood, within a second and without touching, the winner had hopped at least 0.25 m away from there, and the loser lost within the next second. It is the foot that counts, because somebody who simply falls over also comes closer with the rest of the body. *Alone*: everything else.

**D-082 Log rolling, step 1: the log, the rules and the speed. (2026-12-24, nobody has practised yet)**

- *The log.* A capsule 0.38 m thick and 3.7 m long, 160 kg, 2.9 kg·m² around its axis, which lies in two bearings 0.48 m above the floor. The bearings slow it down by 1 N·m for every rad/s, as water would. Everybody stands 1 m from the middle line, feet 35 cm apart, both looking the same way. Its friction is between 1.0 and 1.2 in every attempt anew.
- *Soles.* 18 small balls under every foot instead of a flat box, which would touch a round log in one or two jumping points.
- *A loophole that was found and closed: stamping.* A foot that comes down with all the strength of the leg was up to 19 mm inside the log before the engine noticed. The rule says that more than 5 mm is a fault of the simulation and the match does not count, so somebody about to lose could have escaped by stamping: with stamping on purpose, 149 of 150 matches did not count. Now this event is calculated with 500 steps per second instead of 250, and carpet and shoe soles together give way by 1 cm before the hard wood begins. The same stamping now gets 1.2 mm deep, and all matches count. `tests/roll.test.ts` repeats it.
- *The basics.* Level 1: a locked log, 10 s. Level 2: a log that is hard to turn (25 N·m for every rad/s), and only the time counts in which it turns at 0.5 rad/s or more, the speed below which a match becomes a draw. Level 3: the free log, 10 s. Level 4: a motor drives the log forwards and backwards in turn, with a new speed of 4 to 8 rad/s every 1.5 to 3 seconds. During practice the motor begins at a quarter of that, 1 to 2 rad/s, and gets faster as the AI gets better. Tests are always at full speed.
- *Who has lost.* Whoever touches the mat with anything, or the log with anything but the feet; whose feet are both off the log for more than 0.6 s (the highest jump of a person takes 0.5 s); whose foot crosses the middle line; who touches the opponent beyond the middle line. If the log turns more slowly than 0.5 rad/s for more than 5 s, it is a draw.
- *Both ends are the same.* The brain knows an inner and an outer leg, not a left and a right one, so it can stand at either end. The same untrained brain against itself won 51 of 100 matches at one end and 49 at the other.
- *Speed on this laptop, one processor thread, all measured in turns:* 5,600 steps a second alone on the log and 3,100 in a duel on it; hopping 7,600 and 5,500. One simulated hour on the log takes 2.7 minutes alone and 4.9 minutes in a duel.

**D-083 The basics of log rolling, first pilot. (2026-12-24)**
Four ways of practising (PPO, SAC, TD3, ES), two AIs each, 48 hours for every level, the same plan as for the hopping duel (D-080). The settings are first guesses. We may change them at most three times (`roll-basics-1` is round 1). A duel is only practised by AIs that pass the last basic level at least 80 times out of 100.

**D-084 Toss and catch, step 1: the arena, the rules and the speed. (2026-12-24, nobody has practised yet)**

- *Start with the easier half.* The tossed person is a soft practice dummy, 1.55 m tall, with joints of foam and rope and without muscles. It lies in the arms of the three from the beginning and is tossed lying down. The spec lets it stand on their hands first; a dummy without muscles cannot stand. For the real person that comes later.
- *Nothing holds anybody.* The model has no constraint between two bodies, so nothing can pull, glue or catapult the dummy: `model.neq` is 0. Hands, arms and friction do everything. Without hands, its centre of mass falls with 9.81 m/s², within 2%.
- *How heavy?* The spec wants 45 kg in the end. Before deciding we asked what these muscles can do. A search over hand-written movements (no learning, not part of the project) found one that tosses 20 kg 0.54 m high, with only the two bases working. For 30 kg and for 45 kg it found none: at 45 kg the arms gave way and the dummy sank by half a metre first. Eight short searches with heavy dummies prove nothing, and a learning AI may find more. But they are the best evidence there is. So levels 1 to 4 have 20 kg, level 5 has 30 kg, and 45 kg waits until somebody passes level 5.
- *Levels.* 1: catch the dummy from 0.3 m above the arms. 2: from 0.8 m, as fast as it comes down after a toss. 3: toss it at least 0.5 m high, and it has to come down within 0.3 m of where it went up. 4: toss and catch in one attempt. 5: the same with 30 kg. The height counts from the moment in which the last hand lets go.
- *A catch* counts when everything is true for two seconds: the arms of at least two people hold it and carry at least 70% of it, its face is up, its trunk leans by 15° to 60°, its centre of mass is 0.7 m or more above the mat and slower than 0.3 m/s.
- *It is over* when the dummy touches the floor, when one of the three touches it with more than the feet, when the dummy's head hits a head, when the push on it is more than 8 times its weight, or after 6 seconds. If two bodies are more than 1 cm inside each other, the attempt is void.
- *One brain for three jobs.* The spec wants a brain of its own for the back. Here all three use the same one, and one of its 125 numbers says which job it has. This is a common way to train teams, and everything else in the project (six ways of practising, storage, tests, pages) works with one brain per attempt. The two bases are mirror images: a test checks that B sees in a mirror exactly what A saw.
- *Faults found on the way.* Six arms in a small space hit each other: with people who move wildly, 43 of 80 attempts were void. Now skin and sleeves give way by 1 cm before bone meets bone, and the dummy always starts where nobody touches it (sometimes a hand had been inside its back from the first moment). After that, 0 of 120 were void.
- *Speed on this laptop, one processor thread, measured in turns:* 3,000 steps a second, compared with 4,400 for two people on the log, 8,000 for the race and 11,400 for hopping alone. One simulated hour takes 5 minutes.
- *The measuring pole* stands next to the dummy and not on the wall, as the spec says. On the wall it would show a wrong height, because the camera looks up at something that is closer than the wall.

**D-085 The second chair final has ten AIs in every room. (2026-12-24, decided before the first of them had begun)**
- *Why.* With five, the first final could not show that ES and SAC beat pure luck: they were one pair short. With ten, the chance to see it rises from about a third to about nine tenths, if they are as good as they were in the first final. The calculation, the rule and what we do if the time is too short are in [EXPERIMENT.md](EXPERIMENT.md), "Ten AIs in every room instead of five".
- *The number of pairs is now counted, not scaled.* The program used to ask for 92% of the pairs, which is right for 5 against 5 only. For 10 against 10 that would have been far too strict, and for 3 against 3 too easy: winning 9 of 9 pairs happens by chance in one case out of ten. `needed` in `src/train/compare.ts` finds the number for rooms of any size, always as strict as 23 of 25.
- *The rooms page* shows ten AIs as two rows of five.

**D-086 The league of the hopping duel: ten rooms, one table. (2026-12-24. Code and a trial run; nobody has practised a duel yet.)**
- *What it is.* Every two AIs have a room of their own, five AIs make ten rooms, and a table shows the best one. The rules are in [EXPERIMENT-EVENTS.md](EXPERIMENT-EVENTS.md). `scripts/league.ts` plays it, `league.html` shows it. The page simulates every match again in the browser, from the same brains and starts, and says so if it gets another result than the one that counts.
- *A serious fault that the trial run showed.* With `--basics` the league is played by brains that have only practised alone. In the first trial, a brain that had never practised beat everybody 100 to 0, even an AI that could stand for 5 seconds. The reason: the ten senses about the opponent are always zero for somebody alone. The brain divides every sense by how much it usually varies, so these came out a hundred times too large as soon as there was an opponent, and drowned everything else. Everybody would have begun the duels by forgetting how to stand.
- *What we changed.* Before the first duel, these ten senses get their natural size and their connections in all networks are set to zero (`src/train/meetOpponents.ts`). So the first duel is fought with exactly the balance that was learned alone. Control, 100 matches against the untrained brain: the same TD3 brain lost 0 to 100 without this step and won 100 to 0 with it. In both cases it was not told where the opponent is, see the next point.
- *A second reason, which needs no change.* Two other senses say where to go: to the next mark, or in a duel to the opponent. Somebody who has not yet learned level 3 (hopping to marks) has never seen a goal a metre away, and falls. Only AIs that have passed levels 3 and 4 will begin with duels. In a trial run the others are not told where the opponent is.
- *Before the training of the duels begins,* everybody who has passed the basics has to beat the untrained brain in such a trial run. The running basics are not touched by any of this.
- *Log rolling* has senses about the opponent too and will need the same step.

**D-087 Senses that wake up at a later level: second round of settings for the hopping duel and log rolling. (2026-12-24)**
- *What we saw.* In the first pilot of the hopping duel, TD3 number 102 passed level 2 (hopping on the spot) in every one of its 20 tests. Then level 3 began, hopping to marks. In the next 19 hours of practice not one test attempt was passed, and the sling still carried as much as on the first day.
- *Why.* It is the fault of D-086 again, at another place. Every sense is divided by how much it has varied so far. "How far away is the next mark?" hardly varies as long as there is nowhere to go: by 0.1 m, because it is then the distance to the spot on which one should stay. So on the first day of level 3, a mark one metre away was more than the largest value a brain can read, and it drowned the balance: the same brain that had hopped for 10 seconds fell after 0.8.
- *The check.* The same stored brain, without any more practice, 30 new starts at every level. Only the smallest allowed spread of these two senses was changed:

| The next mark counts as varying by at least | Level 2 passed | Level 3 passed | Stays up at level 3 (median) | Marks reached in all 30 |
|---|---|---|---|---|
| as it was (they had varied by 0.11 m and 0.10 m) | 30 of 30 | 0 of 30 | 0.8 s | 0 |
| 0.25 m | 30 of 30 | 0 of 30 | 0.9 s | 3 |
| 0.5 m | 30 of 30 | 7 of 30 | 4.0 s | 37 |
| **1 m** | 28 of 30 | 2 of 30 | 10.0 s (the whole attempt) | 35 |
| 2 m | 26 of 30 | 0 of 30 | 10.0 s | 17 |

- *What we chose.* 1 m, for three reasons: nobody forgets to stand, there is still a pull towards the mark, and it is the same natural size that the senses about the opponent get before the first duel. It is one brain of one way of practising, so the table shows the fault clearly but does not prove that 1 m is the best number.
- *The same trap elsewhere.* We measured all senses of all events at all levels. In log rolling the log is locked at level 1, so its speed, and how quickly it gets faster, would have arrived a hundred times too large at level 2. They now count as varying by at least 1 rad/s and 2 rad/s². In the toss, "how high it still has to go" is always zero until level 3 and now counts as varying by 1 m. The rule is `least` in the shape of the brain; `tests/wakingSenses.test.ts` checks it in all three events and for all six ways of practising.
- *What it does not touch.* The chair and back to back have no such senses. Their training is unchanged, checked byte for byte for the chair.
- *An honest limit of the race.* The race has it too: "which leg comes next" is always zero at level 1. Its qualifier is running and keeps its rule, which is the same for everybody. But ways of practising that recover badly from such a shock may look worse there than they are.
- *Rounds.* `duel-basics-2` and `roll-basics-2` are the second of at most three rounds of settings. For log rolling the first round had not begun yet. Everybody starts from zero, two AIs for every way of practising. On the log all six ways take part, because each event has to choose its own five. In the hopping duel ES is left out: both of its AIs practised level 1, standing on one foot, for the full 48 hours and never passed it. That leaves five.

**D-088 The matches on the log. (2026-12-24. Code and tests only; nobody has practised a match yet.)**
- *One framework for both events.* `src/sim/battles.ts` lists what is different between the hopping duel and log rolling. Practice against the own past, the official tests, the strength and the league are the same code for both. On the log, too, winning is worth 1, losing -1 and a draw -0.1, and the few points for standing upright with the weight above the log shrink to nothing in the first 12 hours.
- *Winning with a sudden stop.* The spec says: the log loses more than half of its speed within half a second, and the other one falls within a second. We added two conditions. The log must turn at 2 rad/s or more before, because otherwise every small step would halve its speed. And the winner must have braked at least as hard as the loser: somebody who stumbles brakes the log too. For that the simulation measures how hard the feet of each of the two turn the log. A test compares this with the speed of the log itself: both people together, minus the friction of the bearings, explain its changes to within 5%.
- *First times worth telling:* the first victory over generation 0, and the first one with a sudden stop.
- *The pages.* `matches.html?event=roll` and `league.html?event=roll` show the log, how fast it turns and which way. `scripts/export-battles.ts` copies brains and results for the published website; the page simulates the matches itself.
- *Many draws among beginners.* In a trial with AIs that had practised for a quarter of an hour, all 100 matches between two of them were draws. We checked: nobody can stand yet, the log turns away under both, and they fall within the 0.1 seconds that the rule calls the same moment. That is right, and should stop when somebody learns to stay up. The league now shows the number of draws in every room.

**D-089 The basics of the hopping duel: the first two graduates. (2026-12-24)**

| First round, 48 hours for every level | Levels passed | Hours needed | Last exam (new starts, at least 80 of 100) |
|---|---|---|---|
| PPO 101 | 4 of 4 | 44.8 | 82 of 100 |
| PPO 102 | 4 of 4 | 67.7 | 80 of 100 |
| TD3 101, 102 | 2 | still at level 3; time up at level 3 | |
| SAC 101, 102 | 1 and 2 | both still practising | |
| ES 101, 102 | 0 | time up at level 1 | |

- *The exam is not a single chance, so we tested again.* Whoever passes 16 of 20 tests twice in a row may take it, and may try again later with other starts. PPO 101 passed level 4 at its second exam (78, then 82). PPO 102 needed five (63, 72, 79, 77, 80). Trying often makes a lucky pass more likely. So both were tested on 200 starts that nobody had used before: PPO 101 passed 157 (79%) and PPO 102 passed 156 (78%). With this many starts the margin of error is 6%. They really are at about 80%, and not above it. Most of the others fell after the push.
- *Can they stand up to an opponent?* D-086 asks for this before any duel is practised. Prepared for their first duel, they met the untrained brain 100 times: PPO 101 won 96 and lost 4, PPO 102 won 93 and lost 7. Most of the time they had touched it less than a second before it fell (93 and 77 times): it stood where their next mark would be, and they hopped there.
- *A trial league of the first round,* 100 matches in every room, nobody has practised a duel: PPO 102 has 273 of 300 points, SAC 102 170.5, TD3 102 152, ES 101 4.5. It shows who has the best basics, not who is the best fighter.
- *PPO passed although the marks arrived too large at level 3 (D-087).* It needed 15 and 26 hours for that level. TD3 and SAC study old pages again and again, and did not recover in the same time. This fits the explanation in D-087, but only the second round can show whether it was the reason.
- *Does one side have an advantage?* Each graduate played 100 matches against itself. PPO 101: 41 to 53 and 6 draws. PPO 102: 50 to 43 and 7 draws. Both are within the 40% to 60% that we had asked for.
- *What one brain has learned stays as it is.* Graduates of the first round keep the sizes of the senses with which they learned.

**D-090 The first duels: a pilot. (2026-12-24)**
PPO 101 and PPO 102 fight against their own past, 24 simulated hours each (`duel-battles-1`), with the settings of D-081. The settings are first guesses, so this pilot counts as the first of at most three rounds for the duels. We look at four things: does the strength rise above what the basics alone gave, how do they win (after a bump, by dodging, or because the other one falls alone), do they wait for a draw, and does the strength keep rising when the points for good behaviour have shrunk to nothing after 12 hours. The league itself waits for graduates of five ways of practising from the second round.

**D-091 The basics of log rolling: the first two graduates. (2026-12-24)**

| First round, 48 hours for every level | Levels passed | Hours needed | Last exam (new starts, at least 80 of 100) | 200 more starts |
|---|---|---|---|---|
| PPO 101 | 4 of 4 | 88.0 | 81 of 100, fourth try (75, 76, 74, 81) | 160 passed (80%) |
| PPO 102 | 4 of 4 | 87.5 | 91 of 100, second try (74, 91) | 178 passed (89%) |
| SAC 101, 102 | 1 | both still practising at level 2 | | |
| TD3 101, 102 | 1 | both still practising at level 2 | | |
| ES 101, 102 | 0 | time up at level 1 | | |

- *The 200 starts were never used before* (seeds from 8,100,000). The margin of error is 6% for PPO 101 and 4% for PPO 102. When PPO 101 fails, it mostly steps down onto the mat (29 of 40). When PPO 102 fails, it always crosses the middle of the log (22 of 22).
- *Can they stand up to an opponent?* Both won 100 of 100 matches against the untrained brain. That sounds better than it is: the untrained brain fell alone in 98 and 94 of them, after a second and a half. A sudden stop of the log decided only 2 and 6.
- *Does one side of the log have an advantage?* Each graduate played 100 matches against itself. PPO 101: 33 to 37 and 30 draws. PPO 102: 53 to 45 and 2 draws. So neither side is better.
- *What the duels still have to teach.* Against itself PPO 101 falls after 2.5 seconds and PPO 102 after 4.9 seconds (the middle match), although both last 10 seconds on the log with a motor in at least 8 of 10 tries. Two people on one log move it in a way that neither has met in practice. We will compare the duels with these two numbers.
- *A trial league of the first round,* 100 matches in every room, nobody has practised a duel: PPO 102 has 300 of 300 points, ES 101 144.5, SAC 102 83, TD3 102 72.5. Those three have not finished the basics, and all of them lose to the untrained brain (0 to 79, 0 to 95, 0 to 95). What they practised is standing on a log that is locked. In these matches the log is free, and there it was worse than knowing nothing. This is a good reason for our rule that only graduates may fight.
- *The first round was useful after all.* We had expected little from it, because the speed of the log arrives far too large when the log begins to turn (D-087). PPO learned level 2 all the same, in 27 and 18 hours. SAC and TD3 have not passed a single attempt in any test there yet, after 3 to 10 hours. This is the same picture as in the hopping duel, and again only the second round can show whether D-087 is the reason. *Added three hours later:* this was too early to say. TD3 102 has passed levels 2 and 3 by now, and TD3 101 and SAC 102 level 2, all with the old sizes. So on the log D-087 slows them down at most; it does not stop them.

**D-092 Who enters the duels keeps the small variations of its movements. (2026-12-24, decided before anybody had practised a duel in the cloud)**
- *What we saw.* In a rehearsal on the laptop a graduate of log rolling practised its first duels. In its seventh round it won 5 of 128 matches, in its ninth none, although its opponents were itself, just after the exam, and the untrained brain. (The stored brain has no coach, so in this rehearsal the coach was new. This alone may explain a part of it.)
- *Why.* While practising, everybody varies their movements a little at every moment. PPO and GRPO learn how much. After an exam it goes back to the first size, 0.3, because a new level needs new movements. In the duels the opponent does not vary anything. We measured what the variations alone cost a graduate against itself, before anything is learned, 40 matches each. (The size that these two had really learned is not stored with their brains, so we tried two smaller ones.)

| Won of 40 | variations of 0.3 | 0.1 | 0.03 |
|---|---|---|---|
| Hopping duel, PPO 101 | 7 | 15 | 16 |
| Hopping duel, PPO 102 | 4 | 16 | 14 |
| Log rolling, PPO 101 (many draws) | 0 | 6 | 8 |
| Log rolling, PPO 102 | 2 | 19 | 19 |

- *What we change.* With 0.3, nearly every match of the first hours is lost before the opponent matters. The movements of a duel are the ones of level 4, only an opponent is new. So PPO and GRPO keep the size that they have learned. Going from level to level stays as it is. SAC, TD3 and MBPO never went back to a first size, and ES varies the whole brain, so nothing changes for them.
- *How we find out whether it helps.* `duel-battles-1` was already waiting in the queue and practises with wide variations. `duel-battles-2` is the same in everything else: the same two graduates, 24 hours each. This is the second of at most three rounds of settings for the hopping duel. We compare the strength after 24 hours, and how many hours each needs until it beats the brain that had just passed the exam.

**D-093 The first duels on the log: a pilot. (2026-12-24)**
PPO 101 and PPO 102 of the first round (D-091) fight against their own past, 24 simulated hours each (`roll-battles-1`), with the settings of D-088 and the small variations of D-092. This is the first of at most three rounds of settings for the duels on the log. We look at the same four things as in D-090. How they win means here: with a sudden stop, or because the other one falls alone. And we compare with what the basics alone gave: against itself PPO 101 fell after 2.5 seconds and PPO 102 after 4.9 seconds (the middle match). The league waits for graduates of five ways of practising from the second round.

**D-094 The second round of the hopping duel has its first two graduates. (2026-12-24; two more have finished without passing, six are still practising)**

| Second round, 48 hours for every level | Levels passed | Hours needed | Last exam | 200 more starts | Against the untrained brain, 100 matches |
|---|---|---|---|---|---|
| PPO 111 | 4 of 4 | 48.5 | 84 of 100, first try | 173 passed (87%) | 85 won, 15 lost |
| PPO 112 | 4 of 4 | 49.1 | 91 of 100, fifth try (69, 73, 78, 74, 91) | 167 passed (84%) | 89 won, 9 lost, 2 drawn |
| GRPO 111, 112 | 0 | time up at level 1 | | | |

- *Level 3 is where D-087 should help.* There PPO needed 15 and 26 hours in the first round, and 12 and 16 hours now. In the last exam both are a little better on fresh starts than the graduates of the first round (87% and 84% instead of 79% and 78%). This points in the right direction, but with two AIs in each round it is no proof.
- *Most of their victories come from contact:* they had touched the untrained brain less than a second before it fell in 81 and 89 of the 100 matches.
- *GRPO has no place in the league of the hopping duel.* It practised level 1 for the whole 48 hours and did not pass a single test. By the rules written down before (EXPERIMENT-EVENTS.md) nobody takes its place: with four ways of practising there would be six rooms instead of ten.
- *SAC, TD3 and MBPO are still practising,* so far with one or two levels.

**D-095 Toss and catch, step 2: the basics, first round. (2026-12-25)**
`toss-basics-1`: PPO, SAC and TD3, two AIs each, levels 1 to 4 with the 20 kg dummy, 48 simulated hours for every level. This is the first of at most three rounds of settings.
- *Why only three ways of practising?* This round asks whether the task can be learned at all. ES and GRPO have not learned to stand in the two duels, where only one person has to stand (0 levels, ES with four AIs and GRPO with two), and MBPO costs the most computing. All six come back when the five best for this event are chosen, if somebody passes.
- *A rehearsal on the laptop* ran without errors for half a simulated hour (PPO) and a few minutes (SAC). The points per attempt rose (PPO from 0.57 to 0.83, SAC to 0.95), and nobody caught the dummy yet: in the last test it fell on the floor in 14 of 20 attempts, and in 5 a catcher fell.
- *Time.* 3,000 physics steps a second on the laptop, so an hour of practice takes at least five minutes of computing. In the cloud every AI has four sittings of 320 minutes, 21 hours. SAC and TD3 may not reach 48 hours at every level in that time. If the time ends an attempt and not the 48 hours, we say so.
- *If it does not work after three rounds,* the page says "not learned yet", as the spec asks.

**D-096 Hopping duel, level 3: SAC and TD3 have found a shortcut. (2026-12-25)**
- *What we saw.* In the two rounds eight AIs of these two ways have reached level 3, and none has passed a single attempt in a test there. Two of them used up all 48 hours. We tested the newest brain of SAC 111 on 60 new starts. In all 60 it hopped once, landed on the first of the three marks, and fell over or let go of its ankle. An attempt lasted 0.5 seconds. PPO 111 needs 7 seconds and reaches all three marks in 53 of 60.
- *Why.* While practising, everybody also gets points on the way to the goal: 5 for every metre closer to the next mark, and 3 for the mark. Falling costs nothing except the points one could still have earned. A dive earns 9 points in half a second, and then a new attempt begins. PPO earns 29, but has to stay up for seven seconds. In practice the others do the same with the help of the sling: about one second, one mark. Without the sling they do not even reach it.
- *So they are not too weak.* They do well what we paid for, and we paid for the wrong thing. People call this reward hacking. It also corrects D-087: the large senses were a real fault, but not what stops SAC and TD3 here, because they stop at the same place in the second round.
- *Nothing is changed while the second round is running.* The rule from before stays: only if fewer than three ways of practising have a graduate, the settings of the basics may change one last time, for everybody. The change would then be: whoever falls or lets go gives back the points for coming closer to the mark they had been on the way to, and a mark is only paid when they are still hopping half a second later. The exam stays the same. It never counted these points.

**D-097 The second round of log rolling has its first graduate. (2026-12-25; the other eleven AIs are still practising or waiting)**
PPO 111 passed all four levels in 72.6 simulated hours; the two of the first round needed 88.0 and 87.5. It passed the last exam at its third try (66, 76, 83 of 100). On 200 more starts it passed 154, which is 77%, with a margin of error of 6%. So its real level is a little below the 80% of the exam or just at it, and the third try was a little lucky. By the rules written down before, it has passed and may fight. Against the untrained brain it won 100 of 100 matches: in 77 the other one fell alone, in 23 a sudden stop of the log decided. Practising never asked for sudden stops.

**D-098 The second chair final is finished. (2026-12-25)** All five ways of practising beat pure luck, and no way is clearly better than another. PPO and SAC taught 8 of 10 AIs, TD3 and MBPO 4, ES 3. Numbers and pairs: [EXPERIMENT.md](EXPERIMENT.md), "Result of the second final".

**D-099 The duel pilots are finished. (2026-12-25)** Six fighters, 24 simulated hours each. We let the newest brains meet others in 100 matches from starts that nobody had used:

| Match | Result |
|---|---|
| Hopping, small variations (round 2) against wide ones (round 1), PPO 101 | 51 to 10, 39 draws |
| Hopping, the same for PPO 102 | 65 to 33, 2 draws |
| Hopping, PPO 101 after 24 hours against itself after the exam | 61 to 5, 34 draws |
| Hopping, PPO 102 the same | 61 to 16, 23 draws |
| Log rolling, PPO 101 after 24 hours against itself after the exam | 98 to 1, 1 draw |
| Log rolling, PPO 102 the same | 82 to 15, 3 draws |
| Hopping, PPO 101 against PPO 102, both after 24 hours | 28 to 22, 50 draws |
| Log rolling, PPO 101 against PPO 102, both after 24 hours | 0 to 9, 91 draws |

- *Practising against your own past works.* All of them became much stronger than they had been after the exam. That also answers whether strength keeps rising when the points for good behaviour are gone after 12 hours: it does on the log (PPO 102: 1760 points at the beginning, 2154 after 12 hours, 2832 ± 286 after 24).
- *D-092 was right.* Keeping the small variations makes better hoppers, for both AIs.
- *They learned to stop the log.* Nobody ever gave extra points for a sudden stop. In the official tests after 12 hours, 15 to 52 of every 100 matches are won with one, against 2 and 6 of 100 right after the exam, when the opponent was the untrained brain.
- *The problem: draws.* When two equally strong fighters meet, they often both stay up until the time is over: half of the hopping matches and 91 of 100 on the log. A draw costs only 0.1, a defeat 1, so not taking any risk is a good plan. A league full of draws says little about who is best.

**D-100 Back to back: the five for the final. (2026-12-25)** The qualifier is finished: SAC 44 of 45 points, TD3 37, ES 22, PPO 14, GRPO 12, MBPO 6. MBPO drops out. Nobody passed level 2 (standing upright together for 3 seconds). SAC 201 came closest with 18 of 20 in one test, but the exam needs 16 or more twice in a row. By our rules the final has the same settings and hours, so it may mostly compare how fast somebody learns level 1. We do not change that afterwards. The final is `backs-final-human`: numbers 1 to 5 and pure luck, 36 hours for every level.

**D-101 Hopping duel: the third and last round of the basics. (2026-12-25, written before anybody has practised in it)**
- *Why.* In the second round only PPO has graduates. SAC, TD3 and GRPO have used up their hours, MBPO is still at level 3. So at most two ways of practising can have a graduate, and the rule for this case was written down before: the settings may change one last time, for everybody.
- *What changes.* At levels 3 and 4, whoever falls or lets go within half a second of landing on a mark gives back the points for the way to it, and the mark itself is only paid after that half second. The exam is exactly as before.
- *Why this should help.* All five learn with the same impatience: a point one second from now is worth 0.6 points now. Counted like that, the dive of SAC 111 was worth 9.3 points and the careful hopping of PPO 111 only 6.4. Diving really was the better plan by our own points. With the new rule it is 1.0 against 6.1.
- *What does not change:* the physics, the exam, the other levels, the hours, the five ways of practising (PPO, SAC, TD3, GRPO, MBPO). Attempts without the new rule come out byte for byte as before.
- *Three AIs instead of two for every way* (numbers 121 to 123), because this is the last round and one graduate is enough for a place in the league. If a way has several, they first find out among themselves who plays for it, as planned.
- *If this fails, too,* the league is played by whoever has a graduate, and the page says which ways of practising did not learn it. The graduates of the second round (PPO 111 and 112) learned with other settings, so they do not play in it.

**D-102 Toss and catch: our own rule was too strict to be passed. (2026-12-25)**
- *What we saw.* Both PPO teams used all 48 hours at level 1 and passed no attempt in any test. But in practice, with the sling carrying 60% of everybody's weight, the points for holding the dummy came to 4.4 seconds per attempt. Two seconds are asked for. At the same time the longest hold without a break was 0.3 seconds, and so the sling never became weaker.
- *Why.* The rule asks that the arms of two people push with at least 10 N, and carry 70% of the dummy, at every moment. The simulation computes contact forces every 4 ms. When the dummy trembles, a contact can vanish for a single step, and the two seconds began again. In 20 attempts we counted about 1,500 such gaps of one step for each team.
- *What we change.* These forces are now averages over the last 0.05 seconds, like on a scale. Everything else still has to be right at every single moment: height, lean, speed, face up, nothing on the floor, no push that is too hard. With the old rule the two teams, with the sling, held it for two seconds in 0 of 20 attempts, now in 20 and 19 of 20. The spec asks for "two seconds", and never for every 4 ms. Tests: trembling for one step is forgiven, letting go for a tenth of a second is not.
- *This gives nobody a result as a gift.* In an exam there is no sling. There, PPO 102 passes 0 of 200 by the new rule, too: in 167 of them a catcher falls. But now the sling can become weaker step by step, and they can learn to do it alone.
- *The second round* is `toss-basics-2`: the same three ways of practising, two new AIs each (numbers 111 and 112), the same hours. The four AIs of the first round that are still practising cannot pass and do not count. The rule was changed before anybody had passed anything, so no result is touched by it.

**D-103 Log rolling: graduates of three ways of practising. (2026-12-25; MBPO is still practising)**

| Second round | Hours | Last exam: tries | 200 more starts | Against the untrained brain, 100 matches |
|---|---|---|---|---|
| SAC 111 | 45.5 | 74, 89 | 175 (88%) | 96 won, 3 lost, 1 drawn |
| TD3 112 | 68.3 | 68, 73, 64, 67, 82 | 173 (87%) | 77 won, 12 lost, 11 drawn |
| PPO 111 | 72.6 | 66, 76, 83 | 154 (77%) | 100 won |
| PPO 112 | 80.9 | 73, 71, 70, 73, 67, 73, 80 | 167 (84%) | 100 won |
| TD3 111 | 84.0 | 92 | 180 (90%) | 89 won, 4 lost, 7 drawn |

SAC 112 used up its time at level 4. ES and GRPO did not learn level 1. So the league has three ways of practising, with three rooms, or four with six rooms if MBPO passes. Three ways are enough for the rule written down before, so the basics are not changed again. In the first round SAC 102 and TD3 102 passed all levels as well, so the idea of D-087 does not explain this event: with the old sizes of the senses it was possible, too.

**D-104 A draw now costs half a defeat. (2026-12-25, agreed with the user before any of these fighters had begun)**
- *What changes.* In both duels a draw costs 0.5 instead of 0.1. The spec said 0.1; the user agreed to change it, because half of the hopping matches and 91 of 100 on the log ended in a draw when two equally strong fighters met (D-099).
- *Why it should help.* Think of somebody who can wait for a draw or attack. Attacking pays if the chance to win is above 45% when a draw costs 0.1, and above 25% when it costs 0.5. The league does not change: there a draw is still half a point.
- *What we will watch.* Fewer draws are only good if the fighters do not become weaker. So the new fighters also meet those of the pilot. A new loophole could be to pull the other one down when all is lost, because half a defeat is better than a whole one. The number of matches in which both fall is written down for this.
- *The first fighters for the league on the log* (`roll-battles-2`): the five graduates of D-103, PPO 111 and 112, SAC 111, TD3 111 and 112, 24 simulated hours each. If MBPO still passes the basics, its graduates practise with the same settings and hours. SAC 112 has not passed and does not fight. This is the second of at most three rounds of settings on the log.
- *For the hopping duel* it is the third and last round of settings (after wide and small variations). It begins when `duel-basics-3` has its graduates.

**D-105 The sling was taken away by single lucky tries. (2026-12-25)**
- *What we saw.* In races, hopping, log rolling and toss and catch, a sling carries part of the weight during practice. It carries 5% less whenever the tries of one round get 75% of the way to the goal on average. But a round is not the same for everybody. PPO and GRPO always have at least 16 tries in a round, ES has 64. SAC, TD3 and MBPO learn after every 250 moments, and that is often only one or two tries. So for them one lucky try was enough.
- *How much it mattered.* At level 3 of the hopping duel SAC 123 reached 0.4 of 3 marks on average, and its sling still went from 60% to 10% within two hours. PPO 121 had to reach 2 marks on average before its sling carried any less. In the race, SAC 201 lost the whole sling with about 1 of 10 steps on average, PPO 201 needed 4 steps before the first change.
- *What we change.* At least 16 tries now decide together, over several rounds if necessary. Nothing changes for PPO, GRPO and ES: short trainings of the chair (PPO, SAC) and the race (PPO, GRPO) come out byte for byte as before. In the logs of five rooms of SAC and TD3 the average of eight rows in a row never reached the mark, so with this rule their slings would have stayed as they were.
- *What it does not prove.* We do not know yet whether the three learn better this way. On the log, SAC 111 and TD3 111 and 112 passed all levels although their slings disappeared early.
- *Which results are touched.* The chair and back to back have no sling. The five for the race stay the same: SAC, TD3 and MBPO are among them in spite of this disadvantage. But a comparison of the hours that they needed in the race, in hopping and on the log is not fair to these three, and we do not draw conclusions from it.
- *Trainings that have already begun* go on with the old rule, because they use the program from the day they were started.

**D-106 A fourth round of hopping basics for SAC, TD3 and MBPO, and the repaired sling in the race final. (2026-12-25, agreed with the user, written before anybody has practised in either)**
- *Why a fourth round.* Our own limit is three rounds of settings per event. This one is not a new idea to make the event easier. It repairs the fault of D-105, which hit only these three. The user decided to allow it.
- *Who practises.* SAC, TD3 and MBPO, three new AIs each (131 to 133), 48 hours for every level, as in the third round. PPO and GRPO always had at least 16 tries in a round, so the repaired rule is exactly the old one for them, and their third round stays valid: PPO 121, 122 and 123 have graduated, the three GRPO did not learn level 1.
- *What counts.* For SAC, TD3 and MBPO only the fourth round. The third goes on, because we cannot take it back, and we publish it. Nobody of these three has graduated in it so far. The best is SAC 123: when the fourth round was started, it had passed 16 of 20 in a test at level 3, so it may well get further. If one of them still graduates there, it does not play in the league: otherwise these three would have had six AIs to choose from, and PPO only three.
- *This is the last round.* If a way has no graduate after it, the page says that it did not learn the basics.
- *The race.* The final was meant to have the same settings as the qualifier. It will use the repaired sling, for everybody. The choice of the five does not depend on it: SAC, TD3 and MBPO got in although the fault was against them.

**D-107 Three-legged race: the five for the final are certain before the qualifier is over. (2026-12-25)**
- *The points now:* PPO 45 of 45, SAC 32, MBPO 27, TD3 16, GRPO 8, ES 7. Four AIs are still practising (MBPO 201 to 203, TD3 202). We went through all the ways in which they can end. PPO, SAC, MBPO and TD3 always stay above GRPO, GRPO always has 8 points and ES always 7. So ES drops out, whatever happens.
- *That is why the final begins now:* the queue is long, and waiting would not change anything about it. The last four finish their qualifier, and we publish that too.
- *It was close.* GRPO and ES are one point apart. All six of their AIs learned to stand (level 1) and none learned the steps on the spot (level 2). GRPO only got the place because it needed fewer hours for level 1.
- *What we expect, so that nobody can say later that we knew it all along:* PPO learned the whole race three times out of three. Nobody else got past level 2 in the qualifier. The repaired sling may help SAC, TD3 and MBPO.
- *Checked before the start:* the same number (PPO 201) with the program of today gives the same model and the same first rounds as in the qualifier.
- *MBPO needs about 28 minutes of computing for every hour of practice.* The 21 hours that GitHub gives one AI are not enough for its 60 hours. It goes on in further runs until its hours are used up, like everybody else.

**D-108 The website shows every test, but keeps only some of the brains. (2026-12-25)**
- *The problem.* We tried out the publishing with the results of today. The pre-trained AIs alone took 696 MB, and the two finals with 30 AIs each are still to come. A website on GitHub may have 1 GB. Whoever opened a single AI had to load up to 15 MB.
- *What we do.* The curve keeps the numbers of every single test, so it looks exactly as before. Of the brains, about 24 for every AI and level are published: the untrained one, the last one, every one where something worth telling happened (the first success, an exam), and others evenly in between. Only these can be picked. Every brain is a file of its own and is loaded when somebody wants to see it.
- *The result:* 170 MB instead of 696 MB, and about 0.1 MB for opening an AI.
- *Nothing is lost.* All brains of all tests stay public in the branches `results/*`. The page still shows a figure only with the numbers of its own brain.
- *Found on the way:* the axis under the curve always began at generation 0 and had a number every 100 generations. SAC counts up to 39,193 generations, and at a higher level all points were squeezed into the right corner. Now the axis begins where the level began.

**D-109 One hour of training in the page, and the same AI on two computers. (2026-12-25)**
- *One hour in Chrome* (`scripts/soak.ts`, PPO, 458 rounds of practice). In the last 20 minutes the page showed 60 pictures per second. While we ran other work on the same laptop it fell to 40 for a moment.
- *Memory.* The size of Chrome's process went up and down between 240 and 430 MB, and nobody could tell from that whether something was piling up. So the script now also asks Chrome to clean up first and to count then. In a second run of 15 minutes that was 76.5 MB after the first minute, 76.7 MB after the last, and never more than 88 MB. Nothing piles up. This exact counting was not done over the whole hour.
- *Two computers.* We trained PPO 1 and SAC 1 of the chair final again on a Mac, for half an hour of practice. All tested brains (after 1,152 and 2,176 tries of PPO, 926 and 1,728 of SAC) are the same as those from GitHub's Linux computers, number by number, and so are the results of the tests. It also shows that nothing we have changed since then touches the chair.

**D-110 The first dummy is caught, and why matches on the log end in a draw. (2026-12-25)**
- *Toss and catch, level 1.* PPO 111 catches the 20 kg dummy from 0.3 m above the arms and holds it for two seconds. It passed after 39.8 hours, at the third try (76, 77 and 80 of 100). In 200 more new starts it succeeded 165 times (83%). PPO 112 used up its 48 hours without a pass; its best test was 17 of 20. In the first round nobody passed a single attempt, so the correction of D-102 has made the level possible. The next level, from 0.8 m, is still far away: after 24 hours the best test is 2 of 20.
- *Log rolling: a draw costs more now, but there are not fewer of them.* We counted the official matches against the own past in the last 6 of 24 hours:

| | A draw costs | Drawn | A sudden stop decided |
|---|---|---|---|
| PPO 101 (pilot) | 0.1 | 16% | 38% |
| PPO 102 (pilot) | 0.1 | 11% | 45% |
| PPO 112 | 0.5 | 45% | 22% |
| PPO 111 | 0.5 | 74% | 6% |

- *This does not show that the new cost is harmful.* The pilots come from another round of the basics, so more than one thing is different. But it did not bring what we had hoped for in D-104. Pulling the other one down did not become a habit: both fell in 1% of the matches or fewer.
- *Why they draw.* Not because they wait. Nearly all draws are whole matches of 30 seconds in which the log keeps turning. The fighters have become so good at staying on that the end of the match comes too early. We let the same brains play the same 14 matches against themselves, once with a limit of 30 seconds and once with 60:

| Against itself, 14 matches | Drawn after 30 s | Drawn after 60 s | Decided after (average) |
|---|---|---|---|
| PPO 111 | 8 | 0 | 33.6 s |
| PPO 112 | 7 | 0 | 30.0 s |
| PPO 102 (pilot) | 13 | 2 | 40.5 s |

- *Hopping is the same story.* There a match ends after 20 seconds. The two pilots of `duel-battles-2`, 20 matches each against themselves: PPO 101 drew 11 of them, with 60 seconds only 2. PPO 102 drew 14, with 60 seconds 8. Against each other, with 60 seconds, nobody drew: 15 to 5 for PPO 101.
- *What follows from it* is for the user to decide, because both limits come from the spec. Our proposal: 60 seconds for every match in both duels. The fighters on the log would not have to practise again, and no result is touched, because no league has been played yet.
- *The page.* The questions H1 to H5 are now answered on the pages of back to back and the three-legged race too, as [EXPERIMENT-EVENTS.md](EXPERIMENT-EVENTS.md) had promised. Only questions whose ways of practising are both in the final are asked, and nothing is answered before all AIs of the question have finished.

**D-111 A match may last a minute. (2026-12-25, agreed with the user before any league had been played)**
- *What changes.* In both duels a match that nobody has lost is a draw after 60 seconds, no longer after 20 (hopping) and 30 (the log). The spec said 20 and 30. The user agreed to change it, because the same matches are nearly all decided if they may last longer (D-110).
- *For whom.* For both leagues, and for every training of fighters that begins from now on. The five fighters on the log have practised with 30 seconds and play their league with 60. That is the same for all of them.
- *The last round of settings for hopping* is therefore: a draw costs 0.5, and a match lasts up to a minute. Everything else stays as in `duel-battles-2`.
- *What stays.* A match that is already on record is played again with the limit of its time, or it would come out differently than it is written down. We checked 36 recorded matches of three fighters, 22 draws among them: all came out the same, to a thousandth of a second.
- *The basics* are practised alone and know nothing of matches. So the fingerprint of the rules has not changed, and no brain has become useless. A new test holds on to the fingerprints of all 24 levels, so that nobody can change them by accident.
- *A rehearsal of a whole league* with the new limit, played by eight hoppers of the first round who only know the basics: 14 rooms, 1,400 matches, none of them void. 91 were draws, 50 of these lasted the whole minute, and 101 matches were decided after the 20 seconds that were the old limit. The page calculated ten of them again in the browser, with the same results. None of this counts for the real league.

**D-112 The pages show a match while it is still being calculated. (2026-12-25)**
- *Why.* A match can now last a minute (D-111). The pages of the matches and of the league calculated a match to its end before they showed its first picture. In the rehearsal one of six rooms was still empty when all the others had already finished a match.
- *What changes.* The engine hands over its pictures as soon as it has them, a third of a second at a time. The rooms of the league take turns, and the one that is closest to running out goes first. In the same rehearsal all six rooms began within a quarter of a second. Nobody knows how a match ends before it does: the result comes with the last picture.
- *If a computer is too slow,* the match waits for the engine. It never guesses what comes next.
- *What stays the same:* every number. A test lets matches take turns while the engine needs more memory in between, and compares them picture by picture with the same matches calculated alone.

**D-113 Toss and catch, level 2: the sling was in the way. (2026-12-25)**
- *What we saw.* PPO 111, the only team that has passed level 1, used up its 48 hours at level 2, where the dummy falls from 0.8 m instead of 0.3 m. Its best test was 2 of 20. In the last hours nearly every attempt failed because the push on the dummy was more than 8 times its weight. In practice, the sling still carried 60% of everybody for 47 of the 48 hours.
- *Why.* The sling carries the dummy too. With 60% in the sling, a dummy from 0.8 m arrives with 2.5 m/s, as fast as one from 0.3 m without a sling. In the test it arrives with 4 m/s. So the team practised for two days what it already knew, and meanwhile it forgot how to stand without help:

| 20 new starts each | Caught |
|---|---|
| After level 2, from 0.8 m, sling carries 60% | 19 |
| the same, 40% | 2 |
| the same, 20% or nothing | 0 |
| After level 1, no sling, from 0.3 m | 18 |
| the same from 0.4 m | 10 |
| the same from 0.5 m | 3 |
| the same from 0.65 m | 2 |
| the same from 0.8 m | 0 |

- *Can the level be passed at all?* Yes. A search over simple hand-written movements (no learning, not part of the project) found one that takes the dummy from 0.8 m with raised arms and gives way. For the first 1.2 seconds, 19 of 20 new starts stayed below 8 times the weight, half of them below 6.6. So the rule stays as it is.
- *What we change for the third and last round of settings.* Only level 1 has a sling, to learn to stand. Level 2 is practised from 0.3 m at first, and 5 cm higher whenever practice reaches 75% of the goal on average, the same rule by which the sling gets shorter. The spec asks for exactly that: first from 0.3 m, then faster and faster. In level 5 the weight grows in the same way, from 20 to 30 kg. Because this is nothing new to find, only more of the same, PPO keeps its small variations there, as in the duels (D-092). Levels 3 and 4 have neither sling nor steps: every centimetre of a toss already gives points. PPO varies its movements widely again there, because tossing is something new. We checked with the graduate of level 1 that this does not end in a heap at once: in 16 tries at level 3 the three stayed on their feet for about 2 of the 6 seconds (3.3 s without widening).
- *What stays:* the physics, all exams, level 1 and the points. The test is always the full level.
- *Who takes part.* Only PPO, four new teams, with 96 hours for every level instead of 48. PPO practises about 21 simulated hours in a real hour, SAC and TD3 only 1 to 3, so a single level would keep them busy for days. That makes toss and catch no comparison of ways of practising, and the page has to say so.
- *Agreed with the user on 25 December.* In a rehearsal of the first round at level 2, a graduate of level 1 reached 61% of the goal on average, and at 75% the drop rises.

**D-114 Did the matches make them stronger? (2026-12-26, before any league had been played)**
- *What we saw.* Three of the five fighters on the log have finished their 24 hours. We let the newest brain of each meet itself as it was right after the basics: 100 matches, 50 from each side, up to 60 seconds, with starts that are used nowhere else.

| Newest brain against itself before its first match | Won | Drawn | Lost |
|---|---|---|---|
| PPO 112 | 73 | 8 | 19 |
| PPO 111 | 36 | 3 | 61 |
| TD3 111 | 28 | 9 | 63 |

- *What that means.* Fighting against yourself for a day does not have to make you better. Two of three have lost something that they could do before. The curve of strength on the page of the matches did not show it for PPO 111: it comes from only ten matches for every opponent, and its margin of error is about 230 points.
- *What we add.* The league plays the same comparison for every AI that has fought, and the page shows it under the table. It gives no points and does not change who plays. The rule for "stronger" and "weaker" is in [EXPERIMENT-EVENTS.md](EXPERIMENT-EVENTS.md). We add it after having seen these three results, and say so there.
- *Also on the page now:* the ways of practising that have no graduate, by name. The rules promised that, and it was missing.
- *Both sides are fair.* Against themselves, 100 matches each, the first side won 49, 51 and 34 times and the second side 51, 48 and 39 times. The rest were draws (PPO 112, PPO 111, TD3 111).

**D-115 The first league on the log, and why three fighters came unprepared. (2026-12-26)**
- *The league.* `roll-battles-2`, played on 26 December: 60 seconds for a match, 100 matches in every room, half of them from each side. ES and GRPO have not passed the basics, MBPO is still practising them. So there were three players and three rooms. In the groups before, PPO 112 had beaten PPO 111 with 96 : 4, and TD3 111 had beaten TD3 112 with 52 : 35 and 13 draws.

| | Against PPO 112 | Against TD3 111 | Against SAC 111 | Points of 200 | Strength |
|---|---|---|---|---|---|
| 1. PPO 112 | | 100 : 0 | 100 : 0 | 200 | 2637 ± 632 |
| 2. TD3 111 | 0 : 100 | | 97 : 0, 3 draws | 98.5 | 1608 ± 118 |
| 3. SAC 111 | 0 : 100 | 0 : 97, 3 draws | | 1.5 | 1193 ± 75 |

By our rule PPO 112 is clearly the best. But many of its matches were no real fights: against SAC 111, 88 of 100 ended because SAC fell without anybody having done anything to it, against TD3 111 48 of 100.
- *Did the matches make them stronger?* Newest brain against itself before its first match, 100 matches with the starts of the league:

| | Won | Drawn | Lost | |
|---|---|---|---|---|
| PPO 112 | 63 | 11 | 26 | stronger |
| PPO 111 | 44 | 2 | 54 | no clear difference (in the first look of D-114, with other starts, 36 : 61) |
| TD3 112 | 31 | 16 | 53 | weaker |
| TD3 111 | 31 | 6 | 63 | weaker |
| SAC 111 | 0 | 0 | 100 | weaker |
- *What we found while we looked for the reason.* Matches are fought on a log that turns freely, which is level 3 of the basics. After it comes level 4, where a motor turns the log. We let the graduates of level 4 stand on the free log again, alone, on 100 starts that are used nowhere else:

| Stays on the free log for 10 seconds, out of 100 | In the exam of level 3 | After level 4, right before the first match |
|---|---|---|
| PPO 111 | 100 | 97 |
| PPO 112 | 100 | 62 |
| SAC 111 | 88 | 6 |
| TD3 112 | 89 | 2 |
| TD3 111 | 85 | 0 |

- *Why.* A network only keeps what it keeps using. The five practised with the motor for 20 to 43 hours, and in that time nobody stood on a free log. It also works the other way round: after 24 hours of matches PPO 112 stayed on the free log in 24 of 24 tries, before them in 10, but on the log with the motor only in 8 of 24, before them in 20. (There we told it that an average opponent was on the log, because it has never been alone since.)
- *Why PPO forgot less* we do not know. It is not the time: SAC 111 had practised with the motor for the shortest time of all (20 hours; PPO 27 and 28, TD3 40 and 43). It may be that SAC and TD3 correct themselves much more often for every hour of practice, and that their notebook starts empty at every level. We have not tested it.
- *Do others have the same problem?* Only events in which the last level is not like the thing that counts. In the hopping duel, level 4 is level 3 with pushes, and nobody forgot anything: PPO 121, 122 and 123 passed level 3 again in 39 of 40 tries each. In all other events the last level is what counts.
- *What it means.* This league shows how strong these five are now. It does not show how well SAC and TD3 can learn to fight, because they had lost the most important skill before their first match. The page says so, with the numbers of the table above. `scripts/league.ts` measures them itself.
- *Proposal, not decided yet:* a fifth level that has nothing new, with the motor in half of the starts and without it in the other half, and then the matches again. It would be the third and last round of settings for the log.

**D-116 Hopping duel: a day of matches made all three PPO fighters stronger, and more careful. (2026-12-26)**
- *What was trained.* `duel-battles-3`, the third and last round of settings for the hopping matches: PPO 121, 122 and 123, 24 hours each, up to 60 seconds for a match, a draw costs half a defeat.
- *Did it help?* Newest brain against itself before its first match, 100 matches with fresh starts, half of them from each side:

| | Won | Drawn | Lost | |
|---|---|---|---|---|
| PPO 121 | 72 | 4 | 24 | stronger |
| PPO 122 | 73 | 15 | 12 | stronger |
| PPO 123 | 90 | 1 | 9 | stronger |

- *But two of them do not beat each other any more.* Against itself PPO 122 drew 98 of 100 matches and PPO 123 drew 99: both keep hopping for the whole minute. PPO 121 against itself: 36 wins from one side, 38 from the other, 26 draws. So the ring is fair for PPO 121. For the other two there are only two decided matches and one, too few to say anything about fairness.
- *What we do not change.* This was the last round of settings. A draw is a real result: whoever cannot be pushed over has learned something. The league will show whether they can also win.

**D-117 Back to back: the final is finished. (2026-12-26)** 30 teams (six rooms, five in each), up to 36 hours for every level, 1.2 million tries.

| | Levels learned by the five teams (of 3) | The middle one |
|---|---|---|
| SAC | 3 3 1 1 1 | level 1 after 0.5 h |
| TD3 | 3 1 1 1 1 | level 1 after 0.5 h |
| PPO | 3 3 1 1 1 | level 1 after 4.0 h |
| ES | 1 1 1 1 0 | level 1 after 2.5 h |
| GRPO | 1 0 0 0 0 | none |
| Pure luck | 0 0 0 0 0 | none |

- *The answers, by the rules written down before.* We only call a difference clear if at least 23 of 25 pairs agree. PPO, TD3 and SAC are clearly better than pure luck (25 of 25 pairs each). ES (22.5) and GRPO (15) are not. There is no clear difference between PPO and ES (15 of 25), SAC and PPO (18) or SAC and TD3 (20). So no way of practising is clearly the best, as in the chair.
- *Five teams learned everything,* also to get up when one partner is heavier. We tested them again on 200 starts that were never used before:

| | Exam of level 3 | How many exams it needed there | Fresh starts, of 200 |
|---|---|---|---|
| SAC 1 | 90 | 1 | 179 (89.5%) |
| SAC 3 | 88 | 2 | 171 (85.5%) |
| TD3 4 | 83 | 1 | 177 (88.5%) |
| PPO 4 | 85 | 2 | 164 (82%) |
| PPO 1 | 80 | 4 | 138 (69%) |

- *A pass can be luck.* PPO 1 took the exam of level 2 22 times and that of level 3 four times before it passed, and on fresh starts it is clearly below 80%. Whoever may repeat an exam often enough passes it one day. We knew that when we wrote the rules, and that is why we publish the second number. The result of the final does not change.
- *Steps up did not hurt here.* SAC and TD3 passed 17 to 20 of 20 tests right after they had entered level 3, and most of the skill stayed (SAC 3 went down to 10 before it passed). In the hopping duel it was gone after a quarter of an hour. We are looking for the reason.

**D-118 Log rolling: ten of twelve AIs have finished the basics, and two get the rest of their hours. (2026-12-26)**
- *The points by the rule written before the start:* PPO, SAC and TD3 16 of 20 each, MBPO 6, ES and GRPO 3 each. Five AIs passed all four levels (PPO 111 and 112, TD3 111 and 112, SAC 111), SAC 112 passed three, MBPO 112 one, and the other five none.
- *A tie that the rule cannot break.* One way should drop out, but ES and GRPO are exactly equal: neither of them learned even to stand on the locked log, so there is no better AI among them either. We do not invent a new rule afterwards. It changes nothing: only graduates play in the league, so neither of them has a place in it, and the page names both as not having passed.
- *MBPO has not had its 48 hours.* It thinks so long that the 21 hours of computing for one AI were used up after 40.8 hours of practice (MBPO 111, level 1) and 37.3 hours (MBPO 112, level 2). The rule says 48 hours for every level, for everybody. So both go on where they stopped (`roll-basics-2-more`), as was decided for the race in D-107.
- *One difference:* they go on with the program of today, in which the sling waits for 16 tries before it carries less (D-105). That can only help them.
- *What can still change:* MBPO keeps its fourth place in any case, because ES and GRPO have finished. If one of the two passes all four levels, it fights for 24 hours like the others, and the league is played again.
- *The rest, 27 December.* Both have now had their 48 hours. MBPO 111 has not passed level 1 (at most 18 of 20 in a test, 0 in the last eight tests), MBPO 112 has not passed level 2 (0 of 20 in all 193 tests). So nothing changes: PPO, SAC and TD3 are the only ways with graduates, and the basics on the log are finished.

**D-119 Toss and catch: the first team can toss, but not straight, and our points are the reason. (2026-12-26)**
- *Where the third round stands.* All four teams (PPO 121 to 124) have passed level 2, the catch from 80 cm. On 200 new starts they caught the dummy 167, 158, 167 and 171 times. PPO 122 has now used up its 96 hours at level 3. After 42 hours it tossed the 20 kg dummy for the first time, later 0.6 to 0.7 m high (0.5 m are asked for). It never passed more than 13 of 20 tries in a test, 16 are needed. In the last six hours it was 1.5 of 20 on average.
- *It got worse while its points stayed high.* From hour 72 to hour 90 it passed fewer and fewer tries (7.2, 4.5 and 3.3 of 20 on average for every six hours), and more and more tosses were crooked (160, 197 and 249 of 480). The points for one try of practice stayed at their highest in the same time (8.8, 8.9 and 8.9; in the hours 54 to 60 they had been 7.8).
- *Why.* A toss counts if the dummy comes down at most 30 cm from where it was let go. But the points of practice only asked how high it flew. We let the last brain toss 60 times on new starts: 36 tosses were crooked and earned 9.7 points on average, 2 were straight and earned 9.9. So practice gave it no reason to toss straight. That is a fault in our points, not something that PPO cannot learn.
- *How crooked?* Those 36 came down 31 to 80 cm away.
- *The repair, written and tested but not in use:* a third of the points of a toss for the height, and two thirds for where it comes down. The same 60 tosses would then earn 10.8 points if straight and 8.3 if crooked, and the further away the less. The test does not change.
- *What happens now.* This was the third and last round for the toss, so we stop here and ask first. The other three teams go on to the end of their hours with the old points.
- *Two more teams later that evening:* PPO 123 and PPO 124 have used up their 96 hours at level 3 as well, without passing (at most 13 and 9 of 20). It is the same picture: in their last day 665 of 1,940 and 983 of 1,940 tosses were crooked, and in the last six hours they passed 3.3 and 0.7 of 20 on average. PPO 121 followed at 21:35: at most 14 of 20, 1,134 of 1,920 crooked in the last day, 3.2 of 20 on average in the last six hours. So with the old points none of the four teams learned to toss, and the third round is over.
- *A fourth round, agreed with the user on the evening of 26 December.* The limit is three rounds, and this is an exception, because the fault was ours. `toss-basics-4`: the four teams keep what they knew after level 2 and learn level 3 again with the new points, 96 hours for every level as before. Decided before it starts: only this round counts for all four teams, also if one of them still passes level 3 with the old points.

**D-120 Forgetting after a step up: two suspects, and a test that can tell them apart. (2026-12-26, written before the test has run)**
- *What we saw.* All seven AIs of SAC and TD3 that ever reached level 4 of the hopping duel passed 6 to 14 of 20 tries when they arrived. In the next test, a quarter of an hour of practice later, all seven passed none, and so far none of them has recovered. Level 4 is level 3 with pushes, so they lost something that they could do.
- *First suspect: the notebook.* SAC, TD3 and MBPO learn from a notebook of old moments, and our program empties it at every step up. A first test on the laptop did not confirm that this is enough: SAC 133 passed level 1, went on with the same level, an empty notebook and no sling, and still passed 20, 12 and 16 of 20 in the next three tests. Then the computer crashed, before the comparison with a full notebook.
- *Second suspect: the sling.* At every step up the sling carries 60% of the weight again. But whoever passes a level can do it without the sling. So the AI is suddenly 60% lighter in practice, gets used to that, and is tested with its full weight.
- *What our old logs say.* Back to back has no sling: there SAC and TD3 kept what they could do after a step up (for example 20, 14, 19, 18 or 17, 15, 14, 14 of 20). The race has one, and there even PPO, which has no notebook, got worse at level 4, which is level 3 for longer: 18, 18, 15, 9, 5, 1, 2, 0 or 15, 3, 0, 0, 0. In D-113 we had found the same thing in the toss and repaired it only there. We should have looked at the other events then.
- *The test* (`step-up-1`, on GitHub's computers): the five AIs of SAC and TD3 that passed level 3 of the hopping duel in the fourth round go on from exactly that moment, for two hours of practice, in four ways: with or without the sling, and with an empty or a full notebook. PPO 121, 122 and 123 do the same with and without the sling. A test of 20 tries every quarter of an hour. The way with the sling and the empty notebook has to come out exactly like the training in the cloud. If not, the test is worth nothing.
- *How we read it, fixed now:* for every AI and every way we count the tries passed in the eight tests after the first one (160 tries). We call something a cause if all five AIs of SAC and TD3 pass more tries without it than with it. By pure chance that happens in 1 of 32 cases.
- *Made more exact on the same evening, still before the results were there:* only one thing may differ from our program. So for the sling we compare "no sling, empty notebook" with our program, and for the notebook "sling, full notebook" with our program. The fourth way (neither of the two) and PPO are shown, but they decide nothing. The rule is now a small program with its own tests: `src/train/stepUp.ts`, `scripts/step-up-result.ts`.
- *What it is good for.* The sling is part of the race, the hopping duel and the log. Trainings that are running keep their rules to the end. Their results remain fair in the sense that everybody had the same rules, but they may say more about who copes with our sling than about who learns the event best. We will write that next to them if the test confirms it.

**D-121 The website now starts with the visitor, not with the AI. (2026-12-26)**
- *Why.* The user asked for a website that feels more human, and whether the project really fits the theme of the contest, "Tech for Student & Community Life". We looked at our own pages as a stranger would. The honest answer: only weakly. The first screen was a control panel for training one AI. The questions about how students practise stood at the very bottom of another page, and there was nothing that people could do together.
- *The first page* now asks "How do you practise?" and offers six sentences, such as "I keep notes and go back over my old tries". Each belongs to one of our rooms, and the ten skeletons above it are the ten AIs of that room in their latest test. Below stand three things that must not be mixed up: what the AIs did, what research with people says, and something to try this week.
- *The sentences are only a picture.* "I want someone to go through every step with me" is our everyday word for what the critic does in PPO. It does not mean that PPO is a student with a tutor. The page says that nobody should copy the AIs.
- *The class page* is for one computer and a projector: count the hands, show the result, talk about it, print a worksheet. The votes stay in the browser tab. We collect nothing. Whether a lead could be chance is decided by the same rule as in the experiment (`src/train/compare.ts`), so a class sees "could still be chance" if that is the truth.
- *What stayed strict.* Every result on both pages is calculated from the result files when the page opens. Only the rules stand in the text (10 seconds, ten AIs for every habit, 60 in all), and `tests/students.test.ts` compares them with the files that started the experiment. The skeletons show the recording of their latest test, frame by frame as it was simulated, and the page calls it a replay. The six pictures of the events are cut from the simulation.
- *A sentence that was wrong.* Our first draft said "same habit, same hours" about the best and the worst AI of a room, and so did our text for the contest. That is not true: whoever passes the exam stops. The quickest AI of the whole final learned it after 1.0 hours (MBPO 9), and others in the same room used up all 36 and still could not do it. Equal for everybody is the time limit, not the time. Now all texts say so.
- *The look.* The colours come from our gym: the green of the wall, the wood of the floor, the orange of the cloth. All pages have the same bar at the top. The old first page is now `train.html`.
- *What is still missing.* No real class has used it yet, so we do not claim that it helps anybody. That needs real students, and only the user can ask them.

**D-122 It was the sling. (2026-12-26, the answer to D-120)**
- *Was the test valid?* Yes. For all eight AIs the way with the sling and the empty notebook came out exactly like the training in the cloud, test by test. `node scripts/step-up-result.ts` prints the table from the files in the branch `results/step-up-1`.
- *Tries passed at level 4 of the hopping duel.* The first column is the test on arrival, of 20. The others are the eight tests of the next two hours together, of 160:

| | On arrival | Our program: sling, empty notebook | Sling, full notebook | No sling, empty notebook | No sling, full notebook |
|---|---|---|---|---|---|
| SAC 131 | 6 | 0 | 6 | 55 | 41 |
| SAC 132 | 12 | 0 | 8 | 71 | 96 |
| SAC 133 | 10 | 0 | 24 | 43 | 65 |
| TD3 131 | 14 | 0 | 8 | 92 | 84 |
| TD3 132 | 12 | 0 | 7 | 43 | 73 |
| PPO 121 | 10 | 57 | | 68 | |
| PPO 122 | 10 | 42 | | 80 | |
| PPO 123 | 8 | 56 | | 74 | |

- *The answer, by the rule fixed before:* both suspects are causes, because all five AIs of SAC and TD3 passed more tries without the one and without the other. But they are not equally strong. A full notebook only puts it off: from an hour and a quarter on, none of the five passed a single try. Without the sling all five still passed some in every test of the two hours, 1 to 16 of 20. When there is no sling, it is not clear whether a full notebook helps (better for three of the five, worse for two).
- *PPO is hurt too,* only less: all three passed more without the sling. By our rule PPO decides nothing here.
- *What it does not say.* Nobody passed level 4 in these two hours. The best test was 18 of 20, once, and the exam needs 16 or more twice in a row. So we know what made them forget. We do not know yet whether SAC and TD3 can learn the level without the sling.
- *How long did they hang in it?* The sling only carries less when practice reaches 75% of the goal on average. In the third and the fourth round seven AIs of SAC and TD3 got to level 4. For five of them it carried 60% from the first to the last hour of practice, up to 48 hours (SAC 133 still has two and a half to go). They practised for two days with 40% of their weight and were tested with all of it. That is what we had found in the toss a day earlier (D-113), and we did not look at the other events then.
- *The race is under the same suspicion.* In the final all five GRPO teams spent all 60 hours of level 2 with 60% in the sling, and so far also all five of MBPO, three of SAC and two of TD3. PPO learned the level, but it also hung there for 67% to 82% of its hours. This is no proof: at level 2 of the race they have to learn something new, and the sling may help with that. So we test it separately (D-123).
- *What it means for our results.* "SAC and TD3 did not learn level 4" is true for our program. It says little about SAC and TD3. In the race, the hopping duel and on the log, everybody had the same rules, but the results also show who copes best with our sling. The pages now say so.
- *Where people can see it.* The first page tells the story under "What if the training wheels go back on?", with the tests of the five AIs from `findings/step-up-1.json`. Next to it stands what we found about people: a survey with 2,005 answers about learning to cycle with and without training wheels ([Mercê and others, 2022](https://www.mdpi.com/1660-4601/19/3/1814)). We have read its abstract, not the whole paper, and the page says that it was a survey and not an experiment.
- *What we change:* whoever has passed a level without the sling goes on without it. That holds for whatever is practised again from now on. Nothing starts again before the user has agreed.

**D-123 Does the sling hold them back in the race too? (2026-12-26, written before the test has run)**
- *The test* (`step-up-2`, on GitHub's computers): all 25 AIs of the race final that learned level 1 go on from exactly that moment with level 2, but without the sling. With the sling we have it already, that is the final itself. To be sure that we start where the cloud started, everybody first repeats half an hour with the sling, and these three tests have to come out exactly the same.
- *How long.* 8 hours of practice, for MBPO 4, because it thinks so long. PPO goes on until it has learned the level, 48 hours at most. The PPO teams do the same with levels 3, 4 and 5, each from the moment at which they had learned the level below in the final. SAC 1 also tries level 3, only to be shown.
- *How we read it, fixed now.* First: for every AI we take the last two of these 8 (or 4) hours, that is eight tests, and look how many steps its tries got on average, without the sling and with it. At least 18 of the 25 AIs have to get further without it. If the sling made no difference, that would happen in 1 of 46 cases. Second: all five PPO teams have to need fewer hours for levels 2 to 5 together. By chance that happens in 1 of 32 cases.
- *What follows.* Only if both come out, we propose to run the final again from level 2 on, for all five ways of practising, with the sling only at level 1. If not, the final stays as it is, and we publish this test next to it. The rule is a program with its own tests: `src/train/stepUp.ts`, `scripts/step-up-race-result.ts`.

**D-124 The last round on the log, and the last hopping level once more without the sling. (2026-12-27, agreed with the user, written before anybody has practised in either)**
- *The log* (`roll-battles-3`), the third and last round of settings. The first league was decided by who had forgotten the free log while a motor turned it ([D-115](DECISIONS.md)). So there is a fifth level that has nothing new: in every second start the motor turns the log, in the others it turns freely. There is no sling. PPO 111 and 112, SAC 111 and TD3 111 and 112 go on from the moment at which they had learned level 4, before their first match: up to 48 hours for level 5, and whoever passes it fights for 24 hours against its own past, as before. SAC 112 has not learned level 4 and does not take part.
- *Hopping* (`duel-battles-4`). SAC 131, 132 and 133 and TD3 131 and 132 go on from the moment at which they had learned level 3, and learn level 4 again, now without the sling ([D-122](DECISIONS.md)): 48 hours, then 24 hours of matches for whoever passes. This is a fifth round, and the limit is three. It is an exception like the fourth one, because the fault was ours again.
- *A check that costs nothing:* the first two hours have to come out exactly like the way "no sling, empty notebook" of the test in D-122, because everything is the same.
- *PPO* learned level 4 in spite of the sling and keeps its place. It had the harder way, so this is no advantage for it. *MBPO* has no AI that could take part: all three have used up their 48 hours at level 3 without passing (D-127).
- *What counts.* In both events only the new graduates and their matches play in the league, together with PPO 121, 122 and 123 in hopping. What came before stays public. Whoever does not pass has no place in the league, and the page says so.
- *What we expect, so that nobody can say later that we knew it all along:* in the test SAC and TD3 passed 5 to 12 of 20 tries on average, and they need 16 twice in a row. They may well fail again.

**D-125 The race: we cannot show that the sling holds them back, except perhaps for PPO. (2026-12-27, the answer to D-123)**
- *The start was right.* All 40 practice runs that count began exactly like the final: their first three tests came out the same. (SAC 1 at level 3, which was only to be shown, did not run, because its saved state was older than its level 3.)
- *First condition: no.* After 8 hours of practice (MBPO 4), 11 of 24 AIs had got further without the sling than with it. 18 of 25 were needed. The 25th, MBPO 3, ran out of computing time after 3.8 hours, but even with it there would be at most 12.
- *Second condition: yes.* All five PPO teams needed less practice for levels 2 to 5 without the sling, 44.5 hours instead of 59.9 on average.

| PPO team | hours for levels 2 to 5 without the sling | with it (the final) |
|---|---|---|
| 1 | 39.7 | 67.7 |
| 2 | 48.6 | 52.6 |
| 3 | 52.6 | 62.6 |
| 4 | 33.7 | 64.5 |
| 5 | 48.0 | 52.0 |

- *So the answer is "not shown",* because both had to come out. As fixed before the test, the final stays as it is, and the page of the race says next to its table what this test found.
- *The five ways one by one, after those first hours:* SAC got further without the sling in 5 of 5 pairs (0.9 to 1.0 steps instead of 0.0 to 0.5), TD3 in 3 of 5, MBPO in 3 of 4, PPO and GRPO in none of 5.
- *What was weak about our rule.* In the final PPO needed 13 to 24 hours of level 2 before its tries got one step far on average, and GRPO never got there in 60. After 8 hours both had about 0 steps with the sling and without it, so ten of the 25 AIs could hardly show any difference, and 18 was hard to reach. We noticed that only afterwards and do not change the rule now. But "not shown" is a weak answer here. It does not mean that the sling makes no difference.
- *Why it is not like the hopping duel.* There the AIs could already hop, and the sling took that away from them. At level 2 of the race they have to learn something new, the steps. The sling can cost them time, but there is nothing yet that they could forget.

**D-126 Toss and catch is finished: three of four teams can toss, nobody can toss and catch. (2026-12-27)**
- *The new points worked (D-119).* With the old ones nobody passed level 3, the toss. Now PPO 123 has passed it after 89 hours, with 82 of 100 in the exam. PPO 121 and PPO 124 have used up their 96 hours; in the last six hours they passed 10.7 and 9.1 of 20 tries on average. PPO 122 has not passed a single try in 385 tests.
- *That exam was lucky.* We repeated it, and the same brain got the same 82 of 100. But on 800 new starts it passed 530, that is 66 of 100. A team as good as that gets 80 or more in only one of about 550 exams. The rule is the rule, so PPO 123 has passed. The page says how good it really is.
- *The three are about equally good.* On the same 200 new starts PPO 121 passed 135, PPO 123 131 and PPO 124 141. They toss the 20 kg dummy at least half a metre high, and straight, in two of three tries.
- *Level 4, toss and catch: nobody.* PPO 123 practised it for another 96 hours and did not hold the dummy for a moment in any of 7,700 tries. In 69 of 100 one of the catchers fell over, in 23 the dummy hit their arms too hard.
- *Our points may be a reason again.* At level 4 they pay for the swing up to a toss of 1.5 m, although 0.5 m is enough, and nothing for where the dummy comes down (that is only in the points of level 3). It tossed higher and higher: 0.70 m in the first test, 0.86 m in the last. We have not tested whether that is why the catchers fall.
- *And one can see something in the replays of level 3:* when the dummy comes down again, one of the three is often already falling backwards from the swing. At level 3 that costs nothing, because the try is over at that moment. At level 4 everybody has to stay on their feet.
- *We stop here.* The limit was three rounds, and the fourth was an exception. So this event ends with what has been learned: all four teams catch a dummy that falls from 80 cm, three can toss one. The website shows round 4 only, also the many tries at level 4 that go wrong.

**D-127 MBPO, and one SAC, get the rest of their hours. (2026-12-27)**
- *The rule:* the same hours of practice for everybody. MBPO thinks so long that the four sittings of GitHub were over before that, just like on the log (D-118) and in the chair final. So the AIs go on where they stopped, with the same rooms, seeds, hours and levels.
- *Hopping* (`duel-basics-4-more`): MBPO 131 had practised level 3 for 34 of 48 hours and MBPO 132 for 28. MBPO 133 has used up its 48 hours without passing (at most 12 of 20). They go on up to level 3 only, because we do not want to put anybody else back into the sling at level 4 (D-122). *That evening:* both have used up their 48 hours too, with 0 of 20 in every test of level 3. So nobody of MBPO goes on to level 4.
- *The race* (`race-final-human-more`, `race-final-human-more-2`): the five of MBPO had practised level 2 for 25 to 37 of 60 hours, and SAC 2 level 3 for 36 of 60.

**D-128 The second league on the log: everybody came prepared this time, and PPO wins every match again. (2026-12-28)**
- *The new level worked.* All five AIs passed level 5, with the motor in half of the tries: PPO 111 after 0.3 hours of practice, PPO 112 after 1.8, SAC 111 after 6.8, TD3 111 after 9.8 and TD3 112 after 14.0. Their exams: 88, 89, 93 (the fourth one), 89 and 80 (the second one each). On the same 200 new starts they passed 177, 167, 190, 170 and 168. Then all five fought against their own past for 24 hours.
- *They were ready.* Right before the first match they stayed on the free log alone in 98, 82, 100, 97 and 84 of 100 tries. Before the first league three of them had managed 6, 2 and 0 ([D-115](DECISIONS.md)).
- *The league,* played on 28 December with the rules of the first one. In the groups before, PPO 111 beat PPO 112 with 95 : 0 and 5 draws, and TD3 111 beat TD3 112 with 72 : 18 and 10 draws. SAC 111 is the only one of SAC. ES, GRPO and MBPO have no graduate.

| | Against PPO 111 | Against SAC 111 | Against TD3 111 | Points of 200 | Strength |
|---|---|---|---|---|---|
| 1. PPO 111 | | 100 : 0 | 100 : 0 | 200 | 2452 ± 626 |
| 2. SAC 111 | 0 : 100 | | 80 : 12, 8 draws | 84 | 1398 ± 83 |
| 3. TD3 111 | 0 : 100 | 12 : 80, 8 draws | | 16 | 1111 ± 65 |

- *What changed.* PPO is clearly the best again, but with the other AI: in the first league PPO 112 had beaten PPO 111 with 96 : 4. SAC and TD3 have changed places too. So one AI is not enough to judge a way of practising, and both leagues together show that better than one alone.
- *Is it fair?* Against itself, 100 matches: SAC 111 won 44 from one side and 53 from the other, TD3 111 31 and 39, PPO 112 15 and 11. PPO 111 drew all 100. No side is better.
- *This was the last round of settings for the log.* The brains and the results of the first league stay in `leagues/archive/roll-1`.

**D-129 Hopping: one AI of SAC has learned the last level without the sling, and the league is one room. (2026-12-28)**
- *Level 4 again, without the sling* (`duel-battles-4`). SAC 131 passed after 28.8 hours, with 81 of 100 in the exam. On 200 new starts it passed 138, that is 69 of 100, so this exam was a lucky one too. SAC 132 and 133 and TD3 131 and 132 used up their 48 hours. At their best they passed 16, 13, 18 and 16 of 20, and all four got worse later: in the last six hours they passed 5.5, 0.6, 5.8 and 0.9 of 20 on average.
- *Was it a valid repeat?* Yes, the first two hours came out exactly like the test of D-122, test by test, for all five.
- *What it says about the sling.* Without it nobody lost everything within 15 minutes, and one of five passed. But it was not the only thing in their way, because four of five did not get there. We had expected that they may well fail ([D-124](DECISIONS.md)).
- *The league.* TD3, GRPO and MBPO have no graduate, so it has only two players and one room. In the group of PPO, PPO 121 beat PPO 122 with 75 : 21 and 4 draws, and PPO 123 with 29 : 25 and 46 draws. PPO 123 beat PPO 122 with 38 : 12 and 50 draws. So PPO 121 played, but it is hardly better than PPO 123.
- *PPO 121 beat SAC 131 with 84 : 9 and 7 draws.* By our rule it is clearly the best (strength 1436 ± 93 against 1048 ± 64). Half of the matches were over within 1.9 seconds. Against the untrained brain SAC 131 only won 51 of 100, and lost 43.
- *Is it fair?* SAC 131 against itself: 37 wins from one side, 42 from the other, 21 draws. PPO 121 was tested in D-116.
- *What it does not say:* that PPO is better at learning to fight than SAC. PPO had three AIs to choose from, and SAC one.

**D-130 A day of matches made all five PPO fighters stronger, and all four of SAC and TD3 weaker. We do not know why. (2026-12-28)**
- *How we know.* Everybody met itself as it was before its first match, 100 times:

| | Won | Drawn | Lost | |
|---|---|---|---|---|
| PPO 111, the log | 89 | 8 | 3 | stronger |
| PPO 112, the log | 88 | 2 | 10 | stronger |
| SAC 111, the log | 9 | 1 | 90 | weaker |
| TD3 111, the log | 9 | 31 | 60 | weaker |
| TD3 112, the log | 3 | 1 | 96 | weaker |
| PPO 121, hopping | 75 | 7 | 18 | stronger |
| PPO 122, hopping | 63 | 26 | 11 | stronger |
| PPO 123, hopping | 97 | 0 | 3 | stronger |
| SAC 131, hopping | 27 | 2 | 71 | weaker |

- *After the first league we thought that SAC and TD3 were weak because they came unprepared* ([D-115](DECISIONS.md)). This time they were prepared, and it happened again. So that was not the whole reason.
- *What they lost is the basics.* We let all nine do them alone again, 40 tries after so many hours of matches: 10 seconds on the free log, or the hopping of level 4. The starts are used nowhere else (`scripts/after-matches.ts`, results in `findings/after-matches-1.json`):

| Passed, of 40 | | Before | 1 h | 3 h | 8 h | 24 h |
|---|---|---|---|---|---|---|
| PPO 111 | the log | 38 | 40 | 37 | 40 | 40 |
| PPO 112 | the log | 32 | 30 | 40 | 40 | 40 |
| SAC 111 | the log | 39 | 4 | 1 | 0 | 0 |
| TD3 111 | the log | 37 | 36 | 28 | 0 | 4 |
| TD3 112 | the log | 34 | 32 | 21 | 0 | 0 |
| PPO 121 | hopping | 33 | 36 | 35 | 36 | 34 |
| PPO 122 | hopping | 33 | 28 | 29 | 32 | 25 |
| PPO 123 | hopping | 35 | 35 | 36 | 35 | 15 |
| SAC 131 | hopping | 29 | 0 | 0 | 0 | 0 |

SAC lost it within the first hour, TD3 between the third and the eighth. The two PPO on the log kept it. Among the three PPO that hop, PPO 121 kept it, PPO 122 lost some, and PPO 123 lost more than half by the end, although it beats its old self with 97 : 3.
- *What this test cannot tell.* A fighter has not been alone since its first match, so we tell it that an average opponent is there. PPO 123 shows that hopping alone and winning are not the same. For SAC and TD3 both tests say the same thing. And most of the matches they lost ended because they fell on their own. The exception is SAC 131 against its old self: there it was pushed over in 64 of 71.
- *What we have not tested.* The notebook of SAC and TD3 starts empty at the first match, and points for winning replace the points for standing. Either could be the reason, or something else. PPO has no notebook and got the same new points. To find out, one would have to change one thing at a time, as in D-120. All three rounds of settings are used up, so we leave it as an open question and say so on the page.
- *We looked for this after the matches.* No rule for it had been written down before, only the one for "stronger" and "weaker" ([D-114](DECISIONS.md)).

**D-131 The race: the final is finished, and for the first time one way of practising is clearly better than another. (2026-12-28)** 30 teams (six rooms, five in each), up to 60 hours for every level, 2.4 million tries.

| | Levels learned by the five teams (of 5) | The middle one |
|---|---|---|
| PPO | 5 5 5 5 5 | level 5 after 67.4 h |
| SAC | 2 2 1 1 1 | level 1 after 1.8 h |
| TD3 | 2 1 1 1 1 | level 1 after 4.3 h |
| MBPO | 1 1 1 1 1 | level 1 after 4.0 h |
| GRPO | 1 1 1 1 1 | level 1 after 23.8 h |
| Pure luck | 0 0 0 0 0 | none |

- *The answers, by the rules written down before.* A difference is only clear if at least 23 of 25 pairs agree. All five ways are clearly better than pure luck (25 of 25 pairs each). PPO is clearly better than SAC (25 of 25), and SAC clearly better than MBPO (25 of 25). Between SAC and TD3 there is no clear difference (21 of 25). ES is not in this final, so the question about it cannot be asked.
- *How to read them.* PPO against SAC is decided by levels: the best team of SAC learned two, the worst of PPO all five. SAC against MBPO is mostly decided by hours: both learned to stand, and every team of SAC did it sooner than every team of MBPO.
- *PPO against the other three* was not one of our questions, so we do not call it a result. But anybody can see it in the table.
- *Is it the sling?* It came back after every level here ([D-122](DECISIONS.md)). We tested that before the final was over, and could not show that it holds the five ways back ([D-125](DECISIONS.md)). PPO learned faster without it too. So the final counts as it is, and its table keeps the note.
- *Is it the same everywhere?* No. In the chair and in back to back PPO and SAC were about equally good. So the answer is about this task: learning five things one after the other, with two people who have to step together.
- *The five winners again,* on 200 starts that were never used before:

| | Exam of level 5 | How many exams it needed there | Fresh starts, of 200 |
|---|---|---|---|
| PPO 1 | 90 | 2 | 182 (91%) |
| PPO 2 | 80 | 1 | 163 (81.5%) |
| PPO 3 | 87 | 1 | 173 (86.5%) |
| PPO 4 | 87 | 1 | 183 (91.5%) |
| PPO 5 | 94 | 1 | 188 (94%) |

All five are above 80%, so none of them has passed by luck.

- *Everybody had the same hours.* The last ones were MBPO 4 and 5, which needed two further runs because MBPO thinks so long ([D-127](DECISIONS.md)). All five of MBPO and all five of GRPO passed 0 of 20 in every single test of level 2.
