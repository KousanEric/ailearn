# AI Sports Day

**What is the best way to practise?** Every student asks this question. We let AIs answer it, live, in a browser.

Five ways of practising, one task: tip a school chair back 12° or more and hold it for 10 seconds, in a physics simulation. Every room has the same bodies, the same untrained brains, the same rules and the same hours of practice. Only one thing is different from room to room: **the way it practises.**

| Room | How it practises | Known as |
|---|---|---|
| Keep what worked | 64 copies try, the better half leads | ES, Evolution Strategies |
| With a coach | somebody judges every single movement | PPO, Proximal Policy Optimization |
| Think twice | a notebook of old tries, slow to change a habit | TD3, Twin Delayed Deep Deterministic Policy Gradient |
| With a notebook | a notebook of old tries, and credit for variety | SAC, Soft Actor-Critic |
| In its head | like SAC, and it also practises in its imagination | MBPO, Model-Based Policy Optimization |
| Pure luck | learns nothing, only draws again | control group |

These five won their places in a qualifier.

## Six events

Different sports suit different kinds of training, so every event looks for its own five ways of practising. The rules for that, written down before the results: [docs/EXPERIMENT-EVENTS.md](docs/EXPERIMENT-EVENTS.md).

| Event | What has to be learned | How far it is (26 December 2026) |
|---|---|---|
| Tipping a chair | tip it back 12° or more for 10 seconds | finished: 60 AIs, all five ways of practising beat pure luck, no way is clearly the best |
| Back to back | two people get up from the floor together | finished: five of 30 teams can stand up together even when one partner is heavier; three ways of practising beat pure luck, no way is clearly the best |
| Three-legged race | 10 m in 15 seconds with two legs tied together | in the final all five PPO pairs have finished the race; SAC, TD3 and MBPO are still practising |
| Hopping duel | hop on one leg and knock the other one over | the three PPO fighters for the league have become stronger by fighting against their own past; SAC, TD3 and MBPO are still practising the basics |
| Log rolling | two people on one log, whoever falls first loses | the first league has been played: PPO 112 won all 200 matches. SAC and TD3 had forgotten how to stand on a free log while they practised on one with a motor |
| Toss and catch | three people toss a 20 kg practice dummy and catch it | two PPO teams catch the dummy from 0.8 m above their arms and hold it, one of them 158 times out of 200; nobody can toss it yet |

In the duels nobody can ever be "100% good", because the opponent gets better too. There every two AIs meet in a room of their own, and a table shows who is the best.

How the rooms differ, in everyday words, and the rules of the experiment, written down before it started: [docs/EXPERIMENT.md](docs/EXPERIMENT.md).

*Simulation only. Please do not try any of this yourself.*

## Everything is real

- No animation is prepared. Every movement comes from a small neural network that controls a simulated body, 50 times a second.
- The figure on screen, the number on its chest and the success rate always belong to the same saved brain.
- If an AI has not learned the task, the page says so. Curves are not smoothed and may go down.
- The curves show every test. To keep the website small, about 24 brains of every AI and level can be watched on it. All the others are public too, in the branches `results/*`.
- "Learned" means: at least 80 successes in 100 new starting positions the AI has never seen.
- Every result can be repeated. The same seed gives exactly the same AI, bit by bit (checked between Node.js and Chrome, and between a Mac and GitHub's Linux computers).

## Try it

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
git clone --single-branch https://github.com/KousanEric/ailearn.git
cd ailearn
npm install
npm run dev        # then open the address it prints
```

Please keep `--single-branch`: that is a download of about 5 MB. Without it, git also fetches every brain of every experiment, more than 1 GB.

- `index.html`: train one AI in your own browser. Pause, look back at any earlier brain, test it again.
- `rooms.html`: watch all rooms next to each other while the trainer below is running.
- `matches.html`: let any two generations of a fighter meet (`?event=roll` for log rolling).
- `league.html`: the table of the league and all its rooms.

```sh
node scripts/rooms.ts --per-room 5 --hours 6 --threads 2   # train all rooms on your own computer
RUNS=runs/rooms node scripts/compare.ts                    # the result, by the rules of the experiment
npm test                                                   # all tests
```

## How it works

Step by step, without needing to know anything about AI: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

```
src/sim     the body, all six events, the physics (MuJoCo), the judges
src/train   the ways of practising, tests, duels, the league, saving
src/stage   the 3D pictures (three.js); they only look, they never influence the training
src/ui      numbers, curves, controls, both languages
scripts     training on a computer without a browser, comparison, bones of the skeleton
```

In every test the AI gets 20 tries, and each time it sits down in a slightly different way. Its brain has 2,731 numbers. It feels the chair's tilt, its own joints and what its feet touch, and it decides how far to bend waist, hips, knees, ankles, shoulders and elbows. The muscles are as strong as those of a healthy 60 kg person, not stronger.

All five ways of practising are written from scratch in TypeScript, without a machine learning library: [src/train/algorithms](src/train/algorithms). Why we decided things the way we did: [docs/DECISIONS.md](docs/DECISIONS.md).

The skeleton, the chair and the gym are made by the program itself. No 3D models or pictures were downloaded.

## Built with

[MuJoCo](https://mujoco.org) (Apache 2.0), [three.js](https://threejs.org) (MIT), [Vite](https://vite.dev) (MIT), [Vitest](https://vitest.dev) (MIT), fonts [Barlow](https://github.com/jpt/barlow) and [Noto Sans SC](https://github.com/notofonts/noto-cjk) (SIL Open Font License 1.1).

The algorithms: [ES](https://arxiv.org/abs/1703.03864) (Salimans and others, 2017), [PPO](https://arxiv.org/abs/1707.06347) (Schulman and others, 2017), [TD3](https://arxiv.org/abs/1802.09477) (Fujimoto and others, 2018), [SAC](https://arxiv.org/abs/1812.05905) (Haarnoja and others, 2018), [MBPO](https://arxiv.org/abs/1906.08253) (Janner and others, 2019), and in the qualifier [GRPO](https://arxiv.org/abs/2402.03300) (Shao and others, 2024).

## AI disclosure

This project was built together with an AI coding assistant, Claude (Anthropic). Claude wrote most of the code and text. The idea, the direction, the rules and the choice of what to compare came from the student, who also decided what to change after seeing results.
