// Brings a training on GitHub's computers to the rooms page on this one, once a minute:
//   node scripts/follow.ts pilot-2        then: RUNS=runs/pilot-2 npm run dev
// A second name is the folder to put it in, for an experiment that adds AIs to another one:
//   node scripts/follow.ts chair-final-human-more chair-final-human
// Ends when the finished results have arrived.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const [name = '', into = name] = process.argv.slice(2);
if (![name, into].every((x) => /^[\w-]+$/.test(x))) throw new Error('which experiment?');
const folder = `runs/${into}`;
mkdirSync(folder, { recursive: true });
const git = (...args: string[]): Buffer => execFileSync('git', args, { maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'ignore'] });
// Only what has changed since `before`: writing the brains of hours ago again every few minutes would keep the whole computer busy.
const unpack = (branch: string, before?: string): void => {
  const changed = before ? git('diff', '--name-only', '--diff-filter=d', before, branch).toString().split('\n').filter(Boolean) : [];
  if (before && !changed.length) return;
  execFileSync('tar', ['-x', '-C', folder], { input: git('archive', branch, ...changed) });
};
const seen = new Map<string, string>();

function look(): boolean {
  git('fetch', '--prune', 'origin', `+refs/heads/live/${name}/*:refs/remotes/origin/live/${name}/*`, '+refs/heads/results/*:refs/remotes/origin/results/*');
  const refs = git('for-each-ref', '--format=%(refname:short) %(objectname)', `refs/remotes/origin/live/${name}`, `refs/remotes/origin/results/${name}`).toString().trim().split('\n').filter(Boolean);
  for (const line of refs) {
    const [branch = '', commit = ''] = line.split(' ');
    if (seen.get(branch) === commit) continue;
    unpack(branch, seen.get(branch));
    seen.set(branch, commit);
    console.log(`${new Date().toLocaleTimeString('en', { hour12: false })}  ${branch}`);
    if (branch.includes('/results/')) return true;
  }
  return false;
}
function again(): void {
  let over = false;
  try {
    over = look();
  } catch (e) {
    console.log(`no news: ${String(e).split('\n')[0]}`);
  }
  if (!over) setTimeout(again, 60000);
}
again();
