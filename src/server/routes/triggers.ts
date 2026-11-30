import { Hono } from 'hono';
import type {
  OnAutomoderatorFilterPostRequest,
  OnModActionRequest,
  TriggerResponse,
} from '@devvit/web/shared';

import { handleApproval, markFiltered } from '../core/approvalComment';

export const triggers = new Hono();

triggers.post('/on-automod-filter-post', async (c) => {
  const input = await c.req.json<OnAutomoderatorFilterPostRequest>();
  const postId = input.post?.id;
  if (!postId) {
    return c.json<TriggerResponse>({ status: 'success', message: 'No post in event' }, 200);
  }

  try {
    await markFiltered(postId);
    console.log(`Remembered filtered post ${postId} (reason: ${input.reason})`);
    return c.json<TriggerResponse>({ status: 'success', message: `Tracked ${postId}` }, 200);
  } catch (error) {
    console.error(`Failed to track filtered post ${postId}: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to track post' }, 400);
  }
});

triggers.post('/on-mod-action', async (c) => {
  const input = await c.req.json<OnModActionRequest>();
  const post = input.targetPost;
  if (input.action !== 'approvelink' || !post?.id) {
    return c.json<TriggerResponse>({ status: 'success', message: 'Ignored' }, 200);
  }

  try {
    const result = await handleApproval({
      id: post.id,
      authorName: input.targetUser?.name ?? '',
      flairText: post.linkFlair?.text ?? '',
    });
    const message = result.commented
      ? `Commented ${result.commentId} on ${post.id}`
      : `Skipped ${post.id}: ${result.reason}`;
    console.log(message);
    return c.json<TriggerResponse>({ status: 'success', message }, 200);
  } catch (error) {
    console.error(`Failed to comment on approved post ${post.id}: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to comment' }, 400);
  }
});
