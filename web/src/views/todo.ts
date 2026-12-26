// Direction D (D140), « À faire » on the Accueil: the section and its rows. The
// items known at once are drawn with the screen; a card loaded on demand (the new tariff, the
// prolonged cold) adds its own with addTodo() once it knows.
import { list } from '../components';
import { orderTodo, type TodoItem } from '../todo';
import { html } from '../trusted';

let items: TodoItem[] = [];

const inner = () =>
  `<h2 id="todo-title">À faire</h2>${list(
    orderTodo(items).map((x) => ({ title: x.title, sub: x.sub, color: `--state-${x.state}`, state: true, href: x.href })),
    'À faire',
  )}`;

/** The section, with the items known when the screen is drawn; hidden while there is nothing to do. */
export function todoSection(known: (TodoItem | null)[]): string {
  items = known.filter((x): x is TodoItem => !!x);
  return `<section class="todo" id="todo" aria-labelledby="todo-title"${items.length ? '' : ' hidden'}>${inner()}</section>`;
}

/** One more item, from a card loaded on demand; nothing when the Accueil is no longer shown. */
export function addTodo(item: TodoItem) {
  const el = document.getElementById('todo');
  if (!el) return;
  items = [...items, item];
  el.innerHTML = html(inner());
  el.hidden = false;
}
