# AI Sports Day

**What is the best way to practise?** Every student asks this question. We let AIs answer it, live, in a browser.

Five rooms, one task: tip a school chair back 12° or more and hold it for 10 seconds, in a physics simulation. Every AI has the same body, the same first brain, the same rules and the same hours of practice. Only one thing is different from room to room: **the way it practises.**

| Room | The way of practising | Known as |
|---|---|---|
| 1 | Pure luck | control group: random search, no learning |
| 2 | Keep what worked | ES, Evolution Strategies |
| 3 | Compare with others | GRPO, Group Relative Policy Optimization |
| 4 | With a coach | PPO, Proximal Policy Optimization |
| 5 | With a notebook | SAC, Soft Actor-Critic |

How the rooms differ, in everyday words, and the rules of the experiment, written down before it started: [docs/EXPERIMENT.md](docs/EXPERIMENT.md).

*Simulation only. Please do not try this on a real chair.*

## Everything is real

- No animation is prepared. Every movement comes from a small neural network that controls a simulated body, 50 times a second.
- The figure on screen, the number on its chest and the success rate always belong to the same saved brain.
- If an AI has not learned the task, the page says so. Curves are not smoothed and may go down.
- "Learned" means: at least 80 successes in 100 new starting positions the AI has never seen.
- Every result can be repeated. The same seed gives exactly the same AI, bit by bit (checked between Node.js and Chrome on one computer).

## Try it

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
npm install
npm run dev        # then open the address it prints
```

- `index.html`: train one AI in your own browser. Pause, look back at any earlier brain, test it again.
- `rooms.html`: watch all rooms next to each other while the trainer below is running.

```sh
node scripts/rooms.ts --per-room 5 --hours 6 --threads 2   # train all rooms on your own computer
node scripts/compare.ts                                    # the result, by the rules of the experiment
npm test                                                   # all tests
```

## How it works

Step by step, without needing to know anything about AI: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

```
src/sim     the chair, the body, the physics (MuJoCo), the judge
src/train   the five ways of practising, tests, saving
src/stage   the 3D pictures (three.js); they only look, they never influence the training
src/ui      numbers, curves, controls, both languages
scripts     training on a computer without a browser, comparison, bones of the skeleton
```

In every test the AI gets 20 tries, and each time it sits down in a slightly different way. Its brain has 2,731 numbers. It feels the chair's tilt, its own joints and what its feet touch, and it decides how far to bend waist, hips, knees, ankles, shoulders and elbows. The muscles are as strong as those of a healthy 60 kg person, not stronger.

All five ways of practising are written from scratch in TypeScript, without a machine learning library: [src/train/algorithms](src/train/algorithms). Why we decided things the way we did: [docs/DECISIONS.md](docs/DECISIONS.md).

The skeleton, the chair and the gym are made by the program itself. No 3D models or pictures were downloaded.

## Built with

[MuJoCo](https://mujoco.org) (Apache 2.0), [three.js](https://threejs.org) (MIT), [Vite](https://vite.dev) (MIT), [Vitest](https://vitest.dev) (MIT), fonts [Barlow](https://github.com/jpt/barlow) and [Noto Sans SC](https://github.com/notofonts/noto-cjk) (SIL Open Font License 1.1).

The algorithms: [ES](https://arxiv.org/abs/1703.03864) (Salimans and others, 2017), [GRPO](https://arxiv.org/abs/2402.03300) (Shao and others, 2024), [PPO](https://arxiv.org/abs/1707.06347) (Schulman and others, 2017), [SAC](https://arxiv.org/abs/1812.05905) (Haarnoja and others, 2018).

## AI disclosure

This project was built together with an AI coding assistant, Claude (Anthropic). Claude wrote most of the code and text. The idea, the direction, the rules and the choice of what to compare came from the student, who also decided what to change after seeing results.
