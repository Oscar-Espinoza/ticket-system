// Comment, reaction, description-mention and timeline actions: authorize the
// session for the project → src/lib/comments.ts (which scopes every id by the
// project). No revalidation — the timeline is fetched client-side.

import { projectAction, roleAllows } from '@/lib/action-auth';
import {
  announceDescriptionMentionsAs,
  createCommentAs,
  deleteCommentAs,
  readIssueTimeline,
  toggleReactionAs,
  updateCommentAs,
  type CommentResult,
} from '@/lib/comments';
import type { IssueTimeline, TimelineComment } from '@/lib/timeline';

export const getIssueTimeline = projectAction('read', async (input: {
  projectId: string;
  ticketId: string;
}, { userId }): Promise<CommentResult<{ timeline: IssueTimeline }>> => {
  return readIssueTimeline(input.projectId, input.ticketId, userId);
});

export const createComment = projectAction('comment', async (input: {
  projectId: string;
  ticketId: string;
  body: string;
  parentId?: string | null;
}, { userId }): Promise<CommentResult<{ comment: TimelineComment }>> => {
  return createCommentAs({ userId }, input.projectId, input);
});

export const updateComment = projectAction('comment', async (input: {
  projectId: string;
  commentId: string;
  body: string;
}, { userId }): Promise<CommentResult<{ editedAt: Date | null }>> => {
  return updateCommentAs({ userId }, input.projectId, input);
});

export const deleteComment = projectAction('comment', async (input: {
  projectId: string;
  commentId: string;
}, { userId, role }): Promise<CommentResult> => {
  return deleteCommentAs(
    { userId, canModerate: roleAllows(role, 'admin') },
    input.projectId,
    input.commentId,
  );
});

export const toggleReaction = projectAction('comment', async (input: {
  projectId: string;
  commentId: string;
  emoji: string;
}, { userId }): Promise<CommentResult<{ reacted: boolean }>> => {
  return toggleReactionAs({ userId }, input.projectId, input);
});

/** Called after a description save; notifies people newly @mentioned in it. */
export const announceDescriptionMentions = projectAction('write', async (input: {
  projectId: string;
  ticketId: string;
  previous: string | null;
  next: string | null;
}, { userId }): Promise<CommentResult<{ mentions: string[] }>> => {
  return announceDescriptionMentionsAs({ userId }, input.projectId, input);
});
