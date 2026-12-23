// Prints where every AI in every room is:  node scripts/progress.ts
import { liveStatus } from './packRun.ts';

const s = liveStatus();
console.log(`last update ${s.secondsSinceUpdate.toFixed(0)} s ago`);
for (const a of s.ais) {
  const curve = a.tests.map((t) => t.passed).join(' ');
  const exam = a.exams.map((e) => ` exam ${e.passed}/${e.of} at gen ${e.generation}`).join('');
  const end = a.learnedAt !== null ? ' LEARNED' : a.finished ? ' time used up' : '';
  console.log(`${a.name.padEnd(12)} gen ${String(a.generation).padStart(3)} ${a.simHours.toFixed(1).padStart(5)} h  best ${(a.tests.at(-1)?.best ?? 0).toFixed(1).padStart(4)} s  passed of 20: ${curve}${exam}${end}`);
}
