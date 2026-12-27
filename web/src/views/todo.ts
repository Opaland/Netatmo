// Direction D (D140), « À faire » on the Accueil: the section and its rows. The items known at
// once are drawn with the screen; a card loaded on demand (the new tariff, the prolonged cold)
// adds its own with addTodo() once it knows.
import { onLock } from '../app';
import { stateIcon } from '../components';
import { orderTodo, type TodoItem } from '../todo';
import { html } from '../trusted';
import { esc } from '../ui';

let items: TodoItem[] = [];
let silenced = new Set<string>(); // keys another line of the Accueil stands for
// the names of rooms and the state of tokens are not kept behind a lock
onLock(() => ((items = []), (silenced = new Set())));

/** What the state is in a word, for who does not see the icon (WCAG 1.4.1: never the colour alone). */
const STATE_WORD = { bad: 'Urgent', warn: 'À vérifier', info: 'À savoir' } as const;

const row = (x: TodoItem) =>
  `<li><a class="row" href="${esc(x.href)}">${stateIcon(x.state)}<span><span class="t"><span class="sr-only">${STATE_WORD[x.state]} : </span>${esc(x.title)}</span><span class="s">${esc(x.sub)}</span></span><span class="v"></span><span class="chev" aria-hidden="true">›</span></a></li>`;
const shown = () => orderTodo(items).filter((x) => !silenced.has(x.key));
const rows = () => shown().map(row).join('');

/**
 * The section, with the items known when the screen is drawn; hidden while there is nothing to do.
 * `#todo-said` says an item that comes later (a status, outside the list that is rewritten).
 */
export function todoSection(known: (TodoItem | null)[]): string {
  items = known.filter((x): x is TodoItem => !!x);
  silenced = new Set();
  return `<section class="todo" id="todo" aria-labelledby="todo-title"${items.length ? '' : ' hidden'}><h2 id="todo-title">À faire</h2><p class="sr-only" role="status" id="todo-said"></p><ul class="list" id="todo-list">${rows()}</ul></section>`;
}

/**
 * Writes the list again. The row that has the focus is written again with it: the focus goes back to
 * it, or, when it has just left the list, to the row that took its place (never lost to the page).
 */
function redraw(el: HTMLElement, ul: HTMLElement) {
  const links = () => [...ul.querySelectorAll<HTMLAnchorElement>('a')];
  const at = links().findIndex((a) => a === document.activeElement);
  const href = at < 0 ? null : links()[at].getAttribute('href');
  ul.innerHTML = html(rows());
  el.hidden = !shown().length;
  if (href === null) return;
  const now = links();
  (now.find((a) => a.getAttribute('href') === href) ?? now[Math.min(at, now.length - 1)] ?? document.querySelector<HTMLElement>('#acts-home a'))?.focus();
}

/**
 * One more item, from a card loaded on demand; nothing when the Accueil is no longer shown. `quiet`:
 * not said by a screen reader (a gain is no news, and it wrote over what had just been said).
 */
export function addTodo(item: TodoItem, quiet = false) {
  const el = document.getElementById('todo');
  const ul = document.getElementById('todo-list');
  if (!el || !ul) return;
  items = [...items, item];
  if (silenced.has(item.key)) return;
  redraw(el, ul);
  const said = document.getElementById('todo-said');
  if (said && !quiet) said.textContent = `Ajouté à « À faire » : ${item.title}`;
}

/** Takes the item of `key` out of the list, now or when it comes: another line says it (D147). */
export function silenceTodo(key: string) {
  silenced.add(key);
  const el = document.getElementById('todo');
  const ul = document.getElementById('todo-list');
  if (!el || !ul || !items.some((x) => x.key === key)) return;
  redraw(el, ul);
}
