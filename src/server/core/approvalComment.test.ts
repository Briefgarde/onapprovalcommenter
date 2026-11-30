import { expect, vi } from 'vitest';
import { test } from '../test';
import {
  handleApproval,
  markFiltered,
  parseFlairRules,
  pickComment,
  renderComment,
  type PostComment,
} from './approvalComment';

const post = { id: 't3_abc123', authorName: 'someone', flairText: 'Meme' };

const fakePoster = () => vi.fn<PostComment>(async () => 't1_new');

const RULES = `
[Question, Help]
Question comment for u/{author}.

Second paragraph.

[Meme]
Meme comment ({flair}) {link}

[*]
Fallback comment.
`;

test('does not comment on posts that were never filtered', async ({ mocks }) => {
  mocks.settings.set({ commentRules: RULES });
  const poster = fakePoster();
  const result = await handleApproval(post, poster);
  expect(result.commented).toBe(false);
  expect(poster).not.toHaveBeenCalled();
});

test('comments once with the matching rule, placeholders filled', async ({ mocks }) => {
  mocks.settings.set({ commentRules: RULES, sticky: true });
  const poster = fakePoster();

  await markFiltered(post.id);
  const result = await handleApproval(post, poster);

  expect(result).toEqual({ commented: true, commentId: 't1_new' });
  expect(poster).toHaveBeenCalledWith(
    't3_abc123',
    'Meme comment (Meme) https://redd.it/abc123',
    true
  );

  // A second approval (e.g. removed then re-approved) must not double comment.
  await markFiltered(post.id);
  expect((await handleApproval(post, poster)).commented).toBe(false);
  expect(poster).toHaveBeenCalledTimes(1);
});

test('skips flairs with no matching rule when there is no [*] fallback', async ({ mocks }) => {
  mocks.settings.set({ commentRules: '[Question]\nhello' });
  const poster = fakePoster();
  await markFiltered(post.id);
  expect((await handleApproval(post, poster)).commented).toBe(false);
  expect(poster).not.toHaveBeenCalled();
});

test('parseFlairRules / pickComment behave like if / elif / else', () => {
  const rules = parseFlairRules(RULES.replaceAll('\n', '\r\n'));
  expect(rules).toHaveLength(3);
  expect(rules[0]?.flairs).toEqual(['question', 'help']);
  expect(rules[0]?.comment).toBe('Question comment for u/{author}.\n\nSecond paragraph.');

  expect(pickComment(rules, 'help')).toContain('Question comment');
  expect(pickComment(rules, ' MEME ')).toContain('Meme comment');
  expect(pickComment(rules, 'Other')).toBe('Fallback comment.');
  expect(pickComment(rules, '')).toBe('Fallback comment.');

  // First match wins: a [*] placed first shadows everything after it.
  expect(pickComment(parseFlairRules('[*]\nall\n[Meme]\nmeme'), 'Meme')).toBe('all');
  // Markdown links are not mistaken for headers; empty rules are dropped.
  expect(parseFlairRules('[A]\n[link](https://x.y)\n[B]\n')).toEqual([
    { flairs: ['a'], comment: '[link](https://x.y)' },
  ]);
  expect(parseFlairRules(undefined)).toEqual([]);

  // Flairs that themselves contain brackets.
  const bracketed = parseFlairRules('[AI-generated, [18+] AI-generated]\nai comment');
  expect(bracketed[0]?.flairs).toEqual(['ai-generated', '[18+] ai-generated']);
  expect(pickComment(bracketed, '[18+] AI-generated')).toBe('ai comment');
  expect(pickComment(bracketed, 'AI-generated')).toBe('ai comment');
  expect(pickComment(parseFlairRules('[[18+] AI-generated]\nx'), '[18+] AI-generated')).toBe('x');
});

test('renderComment replaces every placeholder occurrence', () => {
  expect(renderComment('{author}/{author}', post)).toBe('someone/someone');
});
