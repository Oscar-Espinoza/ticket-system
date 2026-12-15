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

// Only the selected instance participates (a ticket can appear under several labels).
export function expandIssue(id: string, update: () => void) {
  const source = Array.from(document.querySelectorAll<HTMLElement>(ISSUE_ITEM))
    .find(node => issueIdOf(node) === id && node.getClientRects().length);
  if (!source || reduce() || !document.startViewTransition) return update();
  source.style.viewTransitionName = 'issue-detail';
  const transition = document.startViewTransition(async () => {
    source.style.removeProperty('view-transition-name');
    update();
    await tick();
    // The detail chunk and the sheet portal mount asynchronously. Bound the
    // wait so an uncached chunk on a slow connection never freezes the board.
    if (!document.querySelector('[data-issue-pane]')) {
      await new Promise<void>(resolve => {
        const finish = () => { clearTimeout(timer); observer.disconnect(); resolve(); };
        const observer = new MutationObserver(() => {
          if (document.querySelector('[data-issue-pane]')) finish();
        });
        const timer = setTimeout(finish, 95);
        observer.observe(document.body, { childList: true, subtree: true });
      });
    }
  });
  void transition.ready.catch(() => {});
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
      if (rect.bottom < 0 || rect.top > innerHeight || rect.left > innerWidth || rect.right < 0) continue;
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
