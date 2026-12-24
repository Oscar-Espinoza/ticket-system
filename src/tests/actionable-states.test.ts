import { describe, expect, it, vi } from 'vitest';

import { branchSetup } from '@/lib/components/github/branch-setup';
import { FormRunner } from '@/lib/svelte/action-runner.svelte';

describe('GitHub branch setup', () => {
  const admin = { projectId: 'atlas', canWrite: true, admin: true, hasRepository: false };

  it('sends guests and members who need a project connection to the roster', () => {
    for (const access of [
      { ...admin, admin: false, canWrite: false, hasRepository: true },
      { ...admin, admin: false, connected: true },
    ]) {
      const step = branchSetup(access);
      expect(step?.href).toBe('/dashboard/projects/atlas/settings/members#roster');
      expect(step?.reason).toBeTruthy();
    }
  });

  it('lets members link their own account once a repository is available', () => {
    expect(branchSetup({ ...admin, admin: false, hasRepository: true, connected: false })?.href)
      .toBe('/dashboard/projects/atlas/settings/github#github-account');
  });

  it('does not assert an account is missing while its lookup is pending', () => {
    expect(branchSetup(admin)?.href).toBe('/dashboard/projects/atlas/settings/github');
  });

  it('directs admins to the first missing setup step', () => {
    expect(branchSetup({ ...admin, connected: false })?.href).toMatch(/#github-account$/);
    expect(branchSetup({ ...admin, connected: true })?.href).toMatch(/#github-repo$/);
    expect(branchSetup({ ...admin, hasRepository: true, connected: true })).toBeNull();
  });
});

it('says so after a dropped response and waits for the reader to press again', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true });
  const form = new FormRunner();
  expect(await form.submit(save)).toBeUndefined();
  expect(form.errors.form).toBeTruthy();
  expect(form.pending).toBe(false);
  expect(save).toHaveBeenCalledTimes(1);
  expect(await form.submit(save)).toEqual({ ok: true });
  expect(form.error).toBeUndefined();
});
