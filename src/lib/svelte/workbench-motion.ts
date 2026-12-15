import { onNavigate } from '$app/navigation';
import { tick } from 'svelte';
import { ISSUE_ITEM, issueIdOf } from '@/lib/components/issues/issue-dom';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const timing = { duration: 175, easing: 'cubic-bezier(.23,1,.32,1)' };

function arrive(node: Element | null) {
  if (node && !reduce()) node.animate([{ opacity: .55, translate: '0 5px' }, { opacity: 1, translate: 'none' }], timing);
}

/** Wait only for the outgoing snapshot. Never block the router on animation completion. */
export function useRouteMotion() {
  onNavigate(nav => {
    if (nav.from?.url.pathname === nav.to?.url.pathname || nav.willUnload || reduce()) return;
    if (!document.startViewTransition) {
      return () => arrive(document.querySelector('[data-app-main]'));
    }
    return new Promise<void>(resolve => {
      const transition = document.startViewTransition(async () => {
        resolve();
        await nav.complete;
      });
      void transition.ready.catch(() => resolve());
      void transition.finished.catch(() => resolve());
    });
  });
}

export function switchLayout(update: () => void) {
  if (reduce()) return update();
  if (!document.startViewTransition) {
    update();
    void tick().then(() => arrive(document.querySelector('[data-issue-view]')));
    return;
  }
  const transition = document.startViewTransition(async () => { update(); await tick(); });
  void transition.ready.catch(() => {});
}

// Capture the visible card before the URL changes. The same issue can appear
// in several groups, and phone lanes stay mounted while hidden.
export function issueOrigin(id: string) {
  if (reduce() || document.querySelector('[data-issue-pane]')) return;
  const items = Array.from(document.querySelectorAll<HTMLElement>(ISSUE_ITEM));
  const source = items.find(node => issueIdOf(node) === id && node.getClientRects().length);
  if (source) return { id, rect: source.getBoundingClientRect(), at: performance.now() };
}

/** Reveal the live detail surface from the card bounds, without scaling text or
 * cross-fading two full-page snapshots. This also works in the phone portal. */
export function revealIssue(panel: HTMLElement, origin: ReturnType<typeof issueOrigin>) {
  if (!origin || origin.id !== panel.dataset.issuePane || reduce() || performance.now() - origin.at > 600) return;
  const from = origin.rect;
  const to = panel.getBoundingClientRect();
  if (from.bottom <= to.top || from.top >= to.bottom || from.right <= to.left || from.left >= to.right) return;
  const inset = [from.top - to.top, to.right - from.right, to.bottom - from.bottom, from.left - to.left]
    .map(n => Math.max(0, n) + 'px').join(' ');
  panel.dataset.opening = '';
  const expansion = panel.animate([
    { clipPath: 'inset(' + inset + ' round var(--radius))', backgroundColor: 'var(--card)' },
    { clipPath: 'inset(0px 0px 0px 0px round 0px)' },
  ], { duration: 260, easing: 'cubic-bezier(.25,.1,.25,1)' });
  const finish = () => { delete panel.dataset.opening; };
  void expansion.finished.then(finish, finish);
  return () => expansion.cancel();
}

/** Capture before a keyed update, including moves across separate column lists. */
export function measureIssues(scope: HTMLElement) {
  if (reduce() || scope.querySelector('[data-dragging]')) return;
  const read = () => Array.from(scope.querySelectorAll<HTMLElement>(ISSUE_ITEM)).map(node => ({
    node, id: issueIdOf(node), rect: node.getBoundingClientRect(), state: node.dataset.stateId,
  }));
  const before = new Map(read().map(item => [item.id, item]));
  return () => {
    if (!scope.isConnected || scope.querySelector('[data-dragging]') || reduce()) return;
    const after = read();
    for (const { node, id, rect, state } of after) {
      if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight || rect.left > innerWidth || rect.right < 0) continue;
      const prev = before.get(id);
      if (!prev) {
        arrive(node);
        continue;
      }
      const dx = prev.rect.left - rect.left, dy = prev.rect.top - rect.top;
      if ((dx || dy) && (!prev.node.isConnected || prev.node === node)) {
        node.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: 'none' }], timing);
      }
      if (prev.state !== state) {
        node.animate([{ boxShadow: '0 0 0 2px var(--primary)' }, { boxShadow: '0 0 0 0 transparent' }], timing);
      }
    }
  };
}
