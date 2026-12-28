// One AI that fights against its own past: a Duellist whose log, brains and complete state are kept in files.
// It takes everything it knows from the highest level of the basics, in the same folder of runs.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { type BattleId, isBattle } from '../src/sim/battles.ts';
import type { LevelId } from '../src/sim/judge.ts';
import { ALGORITHMS } from '../src/train/algorithms/index.ts';
import { BATTLE_SETTINGS, worldHash } from '../src/train/config.ts';
import { DUEL_TEST_EVERY, type DuelSnapshot, Duellist, MATCHES, type OfficialRow, type PractiseRow, beginner } from '../src/train/duellist.ts';
import { encodeFloats } from '../src/train/exported.ts';
import { type RunJobs, type Snapshot, graduated } from '../src/train/learner.ts';
import type { Fighter } from '../src/train/rollouts.ts';
import { type AiSpec, SAVE_EVERY, aiName, busySeconds, flatten, replaceFile } from './trainee.ts';

export const duelName = (s: Pick<AiSpec, 'algorithm' | 'seed'>): string => `${s.algorithm}-s${s.seed}-duel`;

export class DuelTrainee {
  readonly name: string;
  readonly duellist: Duellist;
  private readonly dir: string;
  private thinking = 0;

  constructor(spec: AiSpec) {
    const { event, algorithm, seed, budget, level } = spec;
    if (!isBattle(event)) throw new Error(`nobody fights in ${event}`);
    this.name = duelName(spec);
    this.dir = `${spec.root}/${this.name}`;
    mkdirSync(this.dir, { recursive: true });
    const config = JSON.stringify({ event, runSeed: seed, level, world: worldHash(event, level), strategy: algorithm, duel: BATTLE_SETTINGS[event], matches: MATCHES, testEvery: DUEL_TEST_EVERY, budget }, null, 2);
    const way = ALGORITHMS[algorithm];
    if (!existsSync(`${this.dir}/state.bin`)) {
      const basics = deserialize(readFileSync(`${spec.root}/${aiName(spec)}/state.bin`)) as Snapshot;
      writeFileSync(`${this.dir}/config.json`, config);
      writeFileSync(`${this.dir}/log.jsonl`, '');
      this.duellist = new Duellist(way, seed, budget, { beginner: beginner(event), mind: graduated(way, basics.mind, true).mind }, event);
      this.keep(0, beginner(event));
      return;
    }
    if (readFileSync(`${this.dir}/config.json`, 'utf8') !== config) throw new Error(`${this.name} was trained with other settings`);
    const { thinking, ...saved } = deserialize(readFileSync(`${this.dir}/state.bin`)) as DuelSnapshot & { thinking: number };
    this.thinking = thinking;
    this.duellist = new Duellist(way, seed, budget, saved, event);
    // Drop log lines from after the saved moment: that work is done again.
    const lines = readFileSync(`${this.dir}/log.jsonl`, 'utf8').split('\n').filter(Boolean);
    const newest = saved.saved.at(-1)!.generation;
    const kept = lines.filter((l) => (JSON.parse(l) as OfficialRow).generation <= newest);
    if (kept.length < lines.length) writeFileSync(`${this.dir}/log.jsonl`, kept.map((l) => `${l}\n`).join(''));
  }
  private keep(generation: number, { params, norm }: Fighter): void {
    replaceFile(`${this.dir}/gen-${generation}.json`, JSON.stringify({ generation, params: encodeFloats(params), mean: encodeFloats(norm.mean), scale: encodeFloats(norm.scale) }));
  }
  private save(): void {
    replaceFile(`${this.dir}/state.bin`, serialize({ ...this.duellist.snapshot, thinking: this.thinking }));
  }

  /** Practise until the next official test is due, take it, save everything. Returns a line worth printing. */
  async untilTested(run: RunJobs, busy = busySeconds): Promise<string> {
    const { duellist } = this;
    let [told, saved, from] = [0, performance.now(), busy()];
    let practised: PractiseRow | null = null;
    const count = (): void => {
      const now = busy();
      this.thinking += now - from;
      from = now;
    };
    while (!duellist.testDue) {
      practised = (await duellist.advance(run)).row as PractiseRow;
      if (performance.now() - told > 4000) {
        replaceFile(`${this.dir}/now.json`, JSON.stringify(practised)); // lets the page show that it is working
        told = performance.now();
      }
      if (performance.now() - saved > SAVE_EVERY) {
        saved = performance.now();
        count();
        this.save();
      }
    }
    count();
    const { row, shown } = await duellist.advance(run, true);
    const official = row as OfficialRow;
    this.keep(official.generation, duellist.snapshot.mind);
    replaceFile(`${this.dir}/view.json`, JSON.stringify({ generation: official.generation, matches: shown.map((m) => ({ ...m, frames: encodeFloats(flatten(m.frames)) })) }));
    if (practised) appendFileSync(`${this.dir}/log.jsonl`, `${JSON.stringify({ ...practised, thinkingSeconds: Math.round(this.thinking) })}\n`);
    appendFileSync(`${this.dir}/log.jsonl`, `${JSON.stringify(official)}\n`);
    // Last, so an interruption anywhere above only means that this slice is done again.
    this.save();
    const first = official.against[0]!;
    return `${this.name} ${official.simHours.toFixed(1)} h of duels: wins ${(100 * official.winRate).toFixed(0)}% against its past, ${first.won}/${first.matches} against generation 0, round ${official.generation}, ${Math.round(this.thinking)} s of computing`;
  }
}
/** The level of the basics that has to be passed before the first duel. */
export const LAST_BASIC = { duel: 4, roll: 5 } as const satisfies Record<BattleId, LevelId>;
