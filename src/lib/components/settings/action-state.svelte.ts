// Form state + pending flag for an action, as the settings
// forms use it: the generated `(prev, formData)` wrappers in `@/lib/actions/*`
// return the next state, `pending` is true while one runs.
//
//   const form = createActionState(updateProjectDetails, {});
//   <form onsubmit={form.onsubmit}> … form.state.errors?.name … form.pending
//
// Call during component init. Unlike a native `<form action>`, the form is
// not reset after the action finishes (typed values survive a validation error;
// on success the refreshed props re-seed the inputs).

import { m } from '@/lib/i18n';
import { toast } from 'svelte-sonner';

export function createActionState<S>(action: (prev: S, data: FormData) => Promise<S>, initial: S) {
  let state = $state.raw<S>(initial);
  let networkError = $state<string>();
  let pending = $state(false);

  async function submit(form: HTMLFormElement | FormData) {
    // Read the fields now: the FormData must reflect the DOM at submit time.
    const data = form instanceof FormData ? form : new FormData(form);
    networkError = undefined;
    pending = true;
    try {
      state = await action(state, data);
    } catch {
      // A dropped response may follow a committed change. Never replay a form automatically.
      networkError = m.common_save_offline();
    } finally {
      pending = false;
    }
  }

  return {
    get state() {
      return state;
    },
    get networkError() {
      return networkError;
    },
    get pending() {
      return pending;
    },
    submit,
    /** `<form onsubmit={form.onsubmit}>` */
    onsubmit(event: SubmitEvent) {
      event.preventDefault();
      void submit(event.currentTarget as HTMLFormElement);
    },
  };
}

export type ActionStateHandle<S> = ReturnType<typeof createActionState<S>>;

/**
 * Toast once per successful action (server and field errors render
 * inline). Call during component init; `getState` is read reactively.
 */
export function useResultToast(
  getState: () => { success?: boolean } | undefined,
  success: string,
) {
  $effect(() => {
    const state = getState();
    if (state?.success) toast.success(success);
  });
}
