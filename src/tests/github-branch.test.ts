import { describe, expect, it } from 'vitest';

import { branchNameFor, branchPrefix, BRANCH_NAME_MAX, isValidBranchName } from '@/lib/github/branch';
import { closingNumbers } from '@/lib/vcs/references';

describe('GitHub branch names and issue references', () => {
  it('keeps a full ticket key and a usable branch even for a long display name', () => {
    const prefix = branchPrefix(null, 'a'.repeat(120));
    const branch = branchNameFor(prefix, 'APP-123', 'Fix tests');
    expect(branch.length).toBeLessThanOrEqual(BRANCH_NAME_MAX);
    expect(branch).toContain('/app-123');
    expect(isValidBranchName(branch)).toBe(true);
  });

  it.each(['feat/.hidden', 'feat.lock/next', 'feat/work.'])('rejects invalid Git ref %s', (name) => {
    expect(isValidBranchName(name)).toBe(false);
    expect(isValidBranchName('feat/work.v1')).toBe(true);
  });

  it('does not close a mentioned issue when the closing word only precedes a longer token', () => {
    expect(closingNumbers('Fixes APP-12beta. Ref APP-12', 'APP')).toEqual([]);
    expect(closingNumbers('Fixes APP-12, APP-13 and APP-14', 'APP')).toEqual([12, 13, 14]);
  });
});
