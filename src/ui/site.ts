// What all pages of the website share: where the results come from, the language, and the way from page to page.
import { studentWords } from './studentWords.ts';
import { EN, ZH, type Words } from './words.ts';

/** Next to a running trainer: its own numbers, right now. On the published website: the files it left behind. */
export const LIVE = import.meta.env.DEV;
export const getJson = async <T>(path: string): Promise<T> => {
  const r = await fetch(LIVE ? `/live-data/${path}` : `${import.meta.env.BASE_URL}rooms/${path}.json`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return (await r.json()) as T;
};
/** The language is the same on every page. */
export const choice = {
  read(): Record<string, unknown> {
    try {
      return JSON.parse(localStorage.getItem('choice') ?? '{}') as Record<string, unknown>;
    } catch {
      return {};
    }
  },
  get words(): Words {
    return this.read()['lang'] === 'zh' ? ZH : EN;
  },
  set lang(lang: 'en' | 'zh') {
    try {
      localStorage.setItem('choice', JSON.stringify({ ...this.read(), lang }));
    } catch {
      /* the page works without it */
    }
  },
};

const PAGES = { home: './index.html', class: './class.html', rooms: './rooms.html', train: './train.html' } as const;
/** The bar at the top. `here`: this page, if it is one of the four. `changed`: somebody has picked the other language. */
export function showNav(bar: HTMLElement, here: keyof typeof PAGES | null, words: Words, changed: (words: Words) => void): void {
  const { nav } = studentWords(words.code);
  const links = (Object.keys(PAGES) as (keyof typeof PAGES)[]).map((page) => {
    const a = Object.assign(document.createElement('a'), { href: PAGES[page], textContent: nav[page] });
    if (page === here) a.setAttribute('aria-current', 'page');
    return a;
  });
  const other = Object.assign(document.createElement('button'), { id: 'language', textContent: words.other });
  other.onclick = () => {
    const next = words === EN ? ZH : EN;
    choice.lang = next === ZH ? 'zh' : 'en';
    changed(next);
  };
  bar.replaceChildren(...links, other);
}
