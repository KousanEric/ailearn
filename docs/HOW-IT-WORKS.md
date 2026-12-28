# How it works

For anyone who wants to understand the code, or has to explain it. No knowledge of AI is needed.

## 1. One moment (a fiftieth of a second)

1. **Feel.** The program reads 38 numbers from the simulated body: how far the chair is tipped and how fast it is moving, where the centre of gravity is, which feet touch the floor, the angle and speed of 11 joints. The AI does not see a picture. ([chairAttempt.ts](../src/sim/chairAttempt.ts), `observe`)
2. **Think.** These numbers go through the brain: a small network of 2,731 numbers. At level 1, 6 of its answers are used: how far to bend the waist, hips, knees, ankles, shoulders and elbows. ([policy.ts](../src/sim/policy.ts))
3. **Move.** The joints pull towards these positions, but never harder than the muscles of a healthy 60 kg person. MuJoCo, a physics engine used in robotics, works out what happens, in 5 small steps. ([chairModel.ts](../src/sim/chairModel.ts))
4. **Judge.** After every small step the rules are checked. Hands on the chair, a foot hooked around a leg, falling off or tipping past 40° end the attempt. ([judge.ts](../src/sim/judge.ts))
5. **Score.** Points for tipping the chair and for keeping the weight above the back legs. Minus points for jerky and tiring movements.

Nobody tells the AI how to do it. It only gets the points.

## 2. One attempt

The figure sits down, each time a little differently. The attempt ends after 14 seconds or at the first broken rule. The result is the longest unbroken time at 12° or more. One wobble below the line sets the clock back to zero.

## 3. One round of practice

Practise, learn from it, repeat. This is the only part that differs between the rooms ([src/train/algorithms](../src/train/algorithms)).

| Room | It practises | Then it learns like this |
|---|---|---|
| Pure luck | 64 new random brains, one try each | It keeps the best brain so far. Nothing else. |
| ES | 64 slightly changed copies of its brain, one try each | It moves the brain a little towards the better half of the copies. |
| PPO | One brain, about 80 seconds of tries, with small random variations | A second network, the coach, predicts how many points are still to come. A movement after which things look better than predicted becomes more likely. |
| TD3 | 5 seconds at a time, with a little shaking | Everything goes into a notebook (the latest 100 minutes). For every new moment it studies 64 random old ones. Two coaches rate them, and the stricter one counts. The habit changes only at every second study step. |
| SAC | 5 seconds at a time, with as much variation as it finds useful | The same notebook and the same coaches. Variety earns extra credit, and the habit changes at every study step. |
| MBPO | Like SAC | It also learns to predict what happens next. Three quarters of what it studies are short moments it has imagined. |

GRPO was in the qualifier and did not reach the final ([why](EXPERIMENT.md#the-qualifier-which-five-are-best-suited)).

What an AI "learns" is always the same thing: those 2,731 numbers change a tiny bit.

## 4. The test

After every 15 minutes of practice (simulated time) the AI takes 20 tests from starting positions that are the same for everybody. In tests there are no random variations, and nothing is learned from them. After two tests in a row with at least 16 successes it takes the exam: 100 starting positions nobody has ever used. 80 successes mean "learned".

## 5. Why the comparison is fair

- AI 1 starts with the same brain in every room. So does AI 2, and so on.
- All rooms get the same body, points, rules and time limit. Whoever passes the exam stops, so a quick learner practises less than the others.
- The questions, the numbers of AIs and the rule for "clearly better" were written down before the experiment began: [EXPERIMENT.md](EXPERIMENT.md).
- Pure luck shows what is possible without learning. A method that does not beat it has taught nothing.

## 6. What makes it repeatable

Computers of different makers can disagree in the last digit of a sine. After a million steps that small difference is a different fall. So the program has its own sine, exponential and random numbers ([det.ts](../src/sim/det.ts)), and the same seed gives the same AI, bit by bit. We checked this between Node.js and Chrome, and between a Mac and GitHub's Linux computers: after half an hour of practice the brains were the same, number by number.

## 7. Questions we expect

**Is this animation?** No. Pick any earlier brain on the curve and press "Test this brain again" under Advanced: the 20 results are calculated anew and compared with the stored ones.

**Why a chair?** Everybody has tipped a chair at school, everybody knows it is hard to hold, and nobody should try it for 10 seconds. That makes it a good task for a simulation.

**Why not use a ready-made AI library?** The five methods had to share everything except the way of practising. With our own code we know that they do. It also has to run inside a web page.

**Does this prove how people should learn?** No. It shows why a habit can help a learner that has nothing else to rely on. For each question we also say what studies with people found, and where they disagree.

**What went wrong on the way?** Quite a lot, and it is all in [DECISIONS.md](DECISIONS.md). Our favourite: at first the AIs earned a point for every second they stayed in the chair. So they learned to sit perfectly still.

**Can an exam be lucky?** Yes. One toss team passed with 82 of 100. The same team on 800 new starts: 66 of 100. A team that good gets 80 or more about once in 550 exams, and we have held hundreds of them. We keep the rule, because it was fixed before, and we write down both numbers (D-126).

**So which way of practising is the best?** It depends on the task. In the chair and in back to back we found no clear winner. In the three-legged race we did: all five PPO teams learned everything, and SAC, the next one, at most two of five levels (D-131).

**Do matches make an AI better?** Not always. All five PPO fighters beat the AI they had been before their first match. All four of SAC and TD3 lost against theirs. SAC 111 could stay on the log in 39 of 40 tries before its first match, and in 4 of 40 after one hour of matches. They forgot the basics while they learned to fight. We do not know why (D-130).

**What was the biggest mistake?** The sling. It carries part of the weight while an AI learns to stand or hop, like training wheels. Whoever passes a level can do it without the sling, but our program put everybody back into it at the next level. Then they practised with 40% of their weight and were tested with all of it, and five of five AIs forgot how to hop within 15 minutes of practice. We found the reason with a test that changes one thing at a time: same AIs, same moment, once with the sling and once without (D-120 and D-122).
