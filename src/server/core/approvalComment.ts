import { reddit, redis, settings } from '@devvit/web/server';

/** How long we remember that a post was filtered. Approvals after this are ignored. */
const FILTER_MEMORY_DAYS = 30;

const filteredKey = (postId: string) => `filtered:${postId}`;
const commentedKey = (postId: string) => `commented:${postId}`;

type PostInfo = {
  id: string;
  authorName: string;
  flairText: string;
};

export type PostComment = (postId: `t3_${string}`, text: string, sticky: boolean) => Promise<string>;

export type ApprovalResult =
  | { commented: true; commentId: string }
  | { commented: false; reason: string };

/** Normalizes a post id to the `t3_` fullname form the Reddit API expects. */
export const toPostId = (id: string): `t3_${string}` =>
  id.startsWith('t3_') ? `t3_${id.slice(3)}` : `t3_${id}`;

export type FlairRule = {
  /** Lowercased flair texts this rule matches. `*` matches any post (the "else" branch). */
  flairs: string[];
  comment: string;
};

// Everything between the line's first `[` and last `]`, so flairs that contain
// brackets themselves (e.g. "[18+] AI-generated") work inside a header.
const HEADER = /^\s*\[(.+)\]\s*$/;

/**
 * Parses the "Comment rules" setting. Format:
 *
 *   [Question, Help]
 *   Comment for posts flaired Question or Help.
 *
 *   [Discussion]
 *   Comment for Discussion posts.
 *
 *   [*]
 *   Comment for any other flair (optional).
 *
 * Rules are checked top to bottom; the first match wins (if / elif / else).
 */
export const parseFlairRules = (raw: string | undefined): FlairRule[] => {
  const rules: FlairRule[] = [];
  let current: { flairs: string[]; lines: string[] } | undefined;

  const flush = () => {
    if (current) {
      const comment = current.lines.join('\n').trim();
      if (comment) rules.push({ flairs: current.flairs, comment });
    }
  };

  for (const line of (raw ?? '').split(/\r?\n/)) {
    const header = HEADER.exec(line);
    if (header?.[1]) {
      flush();
      const flairs = header[1]
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length > 0);
      current = { flairs, lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();
  return rules;
};

/** Returns the comment of the first rule matching the flair, or undefined if none match. */
export const pickComment = (rules: FlairRule[], flairText: string): string | undefined => {
  const flair = flairText.trim().toLowerCase();
  return rules.find((r) => r.flairs.includes('*') || r.flairs.includes(flair))?.comment;
};

/** Replaces {author}, {flair} and {link} placeholders in the comment template. */
export const renderComment = (template: string, post: PostInfo): string =>
  template
    .replaceAll('{author}', post.authorName)
    .replaceAll('{flair}', post.flairText)
    .replaceAll('{link}', `https://redd.it/${toPostId(post.id).slice(3)}`);

/** Called when AutoModerator filters a post: remember it so a later approval comments. */
export const markFiltered = async (postId: string): Promise<void> => {
  const expiration = new Date(Date.now() + FILTER_MEMORY_DAYS * 24 * 60 * 60 * 1000);
  await redis.set(filteredKey(postId), '1', { expiration });
};

/** Called when a mod approves a post. Comments only if the post was previously filtered. */
export const handleApproval = async (
  post: PostInfo,
  postComment: PostComment = postCommentViaReddit
): Promise<ApprovalResult> => {
  const wasFiltered = await redis.get(filteredKey(post.id));
  if (!wasFiltered) {
    return { commented: false, reason: 'post was not filtered by AutoModerator' };
  }

  const rules = parseFlairRules(await settings.get<string>('commentRules'));
  const template = pickComment(rules, post.flairText);
  if (!template) {
    return { commented: false, reason: `no comment rule matches flair "${post.flairText}"` };
  }

  // Guard against double comments if the post is approved more than once
  // or the trigger is delivered twice.
  const attempts = await redis.incrBy(commentedKey(post.id), 1);
  if (attempts > 1) {
    return { commented: false, reason: 'already commented on this post' };
  }

  const sticky = (await settings.get<boolean>('sticky')) ?? false;
  let commentId: string;
  try {
    commentId = await postComment(toPostId(post.id), renderComment(template, post), sticky);
  } catch (error) {
    // Let a later re-approval retry instead of being blocked by the guard.
    await redis.del(commentedKey(post.id));
    throw error;
  }

  await redis.del(filteredKey(post.id));
  return { commented: true, commentId };
};

/** Posts the comment as the app account, optionally distinguished + stickied. */
const postCommentViaReddit: PostComment = async (postId, text, sticky) => {
  const comment = await reddit.submitComment({ id: postId, text, runAs: 'APP' });
  if (sticky) {
    await comment.distinguish(true);
  }
  return comment.id;
};
