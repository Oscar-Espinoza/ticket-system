import { m } from '@/lib/i18n';

/**
 * An action's `error` as the sentence a user sees. Actions answer 'Forbidden' for "signed in, but your
 * role can't do this"; every other error is already text for the user.
 */
export function actionErrorText(error: string, forbidden: string = m.projects_no_permission()): string {
  return error === 'Forbidden' ? forbidden : error;
}
