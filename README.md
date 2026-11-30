# On Approval Commenter

A Devvit app that posts a comment on a post when a moderator manually approves it after AutoModerator filtered it. AutoModerator has no "on approval" trigger; this app adds one.

## How it works

1. AutoModerator filters a post (`action: filter`), which fires `onAutomoderatorFilterPost`. The app remembers the post for 30 days.
2. A moderator approves the post, which fires `onModAction` with `approvelink`. If the post had been filtered, the app comments on it as the app account and can distinguish and sticky that comment.
3. Each post gets at most one comment, even if it is removed and approved again.

Approving a post that AutoModerator never filtered does nothing.

## Settings (per subreddit, after install)

| Setting | Description |
| --- | --- |
| Comment rules | One block per flair, checked top to bottom; the first match wins. See the example below. |
| Distinguish and sticky | Pins the comment as a mod comment. On by default. |

Comment rules example:

```
[Question, Help]
Hi u/{author}, thanks for your question! Remember to mark it solved.

[Discussion]
Approved. Please keep the discussion civil.

[*]
Hi u/{author}, your post has been approved.
```

- `[Flair A, Flair B]` matches either flair. Matching ignores case.
- `[*]` matches any flair, so put it last as the "else" block. Without it, posts whose flair matches no rule get no comment.
- Comments are Markdown and can span several lines. Placeholders: `{author}`, `{flair}`, `{link}`.

## Commands

- `npm run dev`: playtest on your test subreddit
- `npm test`: type-check, lint, unit tests, build
- `npm run deploy` / `npm run launch`: upload / publish
