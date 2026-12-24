// The result contract every server action shares with the forms that call it:
// `{ ok: true, …value }` or `{ ok: false, error, field? }`, where `error` is
// user-facing text except the two auth sentinels below (the UI maps
// 'Forbidden' with actionErrorText). Plus the input checks most actions need.

import { getRequestEvent } from '$app/server';
import { HEX_COLOR_RE } from '@/lib/colors';
import { m } from '@/lib/i18n';

export type Fail<Field extends string = string> = {
  ok: false;
  error: string;
  field?: Field;
  /** Every refused field at once, when the action checks a whole form. */
  errors?: Partial<Record<Field, string>>;
};

export type ActionResult<T = object, Field extends string = string> = ({ ok: true } & T) | Fail<Field>;

export const NOT_AUTHENTICATED = { ok: false, error: 'Not authenticated' } as const;
export const FORBIDDEN = { ok: false, error: 'Forbidden' } as const;

/** What an authorization gate hands back when it refuses. */
export type AuthFail = typeof NOT_AUTHENTICATED | typeof FORBIDDEN;

export function fail<Field extends string = never>(error: string, field?: Field): Fail<Field> {
  return field === undefined ? { ok: false, error } : { ok: false, error, field };
}

/** Refuses a form, naming each field with a problem; null when no field has one. */
export function failFields<Field extends string>(problems: Partial<Record<Field, string | null | false>>): Fail<Field> | null {
  const found = Object.entries(problems).filter((entry): entry is [Field, string] => Boolean(entry[1]));
  if (!found.length) return null;
  const [[field, error]] = found;
  return { ok: false, error, field, errors: Object.fromEntries(found) as Partial<Record<Field, string>> };
}

export const isFail = (value: unknown): value is Fail =>
  typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;

/** What refuse() throws. */
export class Refusal extends Error {
  constructor(readonly answer: Fail) {
    super(answer.error);
  }
}

/**
 * Stops the action from inside a check or a helper: the user gets this message.
 * Works in actions built with userAction, projectAction or workspaceAction;
 * the action's own body can also `return fail(…)`.
 */
export function refuse(error: string, field?: string): never {
  throw new Refusal(field === undefined ? { ok: false, error } : { ok: false, error, field });
}

/** Runs an action's body and turns a refuse() inside it into the answer. */
export async function answer<R>(body: () => Promise<R | Fail>): Promise<R> {
  try {
    return (await body()) as R;
  } catch (err) {
    if (err instanceof Refusal) return err.answer as R;
    throw err;
  }
}

const wrote = new WeakSet<Request>();

/**
 * Marks an action whose client wrapper refreshes the loaded page data once the
 * write resolves: scripts/gen-remote-actions.mjs looks for the call when it
 * generates src/lib/actions/*, and run() then sends the change token along.
 */
export function refreshesData(): void {
  try {
    wrote.add(getRequestEvent().request);
  } catch {
    // Called outside a request (tests, jobs): nobody to tell.
  }
}

/** Whether refreshesData() was called during `request`. */
export const didWrite = (request: Request) => wrote.has(request);

// ---------------------------------------------------------------------------
// Input checks. Each returns the cleaned value or refuses, naming the field.
// ---------------------------------------------------------------------------

/** The field's name as the user sees it, in the current language. */
function labelOf(field: string): string {
  switch (field) {
    case 'name':
      return m.common_name();
    case 'title':
      return m.common_field_title();
    case 'description':
      return m.common_description();
    default:
      return field.charAt(0).toUpperCase() + field.slice(1);
  }
}

/** Trimmed text ('' for anything else). */
export const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Trimmed, non-empty, at most `max` characters: "Name is required." / "Name must be 40 characters or fewer." */
export function requiredText(value: unknown, field: string, max: number): string {
  const text = trimmed(value);
  if (!text) refuse(m.common_err_required({ field: labelOf(field) }), field);
  if (text.length > max) refuse(m.common_err_too_long({ field: labelOf(field), max }), field);
  return text;
}

/** Trimmed, at most `max` characters, blank → null (anything but text counts as blank). */
export function optionalText(value: unknown, field: string, max: number): string | null {
  const text = trimmed(value);
  if (text.length > max) refuse(m.common_err_too_long({ field: labelOf(field), max }), field);
  return text || null;
}

/**
 * Description that may be absent (null/undefined → null); unlike optionalText it
 * rejects non-text and measures the untrimmed length.
 */
export function descriptionOrNull(value: unknown, max: number): string | null {
  if (value == null) return null;
  if (typeof value !== 'string' || value.length > max) {
    refuse(m.common_err_too_long({ field: labelOf('description'), max }), 'description');
  }
  return value.trim() || null;
}

/** `#rrggbb`, returned lower-cased. */
export function hexColor(value: unknown): string {
  if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) {
    refuse(m.common_err_hex_color(), 'color');
  }
  return value.toLowerCase();
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trimmed, lower-cased address of at most 254 characters. */
export function emailAddress(value: unknown): string {
  const email = trimmed(value).toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) refuse(m.common_err_email(), 'email');
  return email;
}

/**
 * The fields the caller sent, each through its check, in the order written;
 * a field left out stays out, so it keeps its value.
 */
export async function sentFields<Checks extends Record<string, (value: unknown) => unknown>>(
  input: object,
  checks: Checks,
): Promise<{ [K in keyof Checks]?: Awaited<ReturnType<Checks[K]>> }> {
  const sent: Record<string, unknown> = {};
  for (const [name, check] of Object.entries(checks)) {
    const value = (input as Record<string, unknown>)[name];
    if (value !== undefined) sent[name] = await check(value);
  }
  return sent as { [K in keyof Checks]?: Awaited<ReturnType<Checks[K]>> };
}
