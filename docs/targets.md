# Targets: where a piece is going

A target is a platform and its rules (`src/shared/targets.ts`): the shapes
it takes, how long a video may be, how loud, what part of the frame the
platform covers with its own buttons and captions, how big the file may
be. jove is told each board's target and its rules; checks read them
([checks.md](checks.md)); export follows them. It's the build target of
[architecture.md](architecture.md), layer 7.

## The targets

| Target | Shapes | Length | Loudness | Covered by the platform (top, bottom, left, right) | File |
|---|---|---|---|---|---|
| YouTube | 16:9 (1920×1080) | none | −14 LUFS | 6%, 6%, 3%, 3% (the edges; title and controls cover more only while paused) | mp4 |
| YouTube Shorts | 9:16, or square | **at most 3 minutes** (hard: longer isn't a Short) | −14 LUFS | 12%, 22%, 6%, 16% | mp4 |
| Instagram Reels | 9:16 | best under 3 minutes (soft: longer isn't shown to people who don't follow you) | −14 LUFS | 14%, 25%, 6%, 16% | mp4 |
| TikTok | 9:16 | best under 10 minutes (soft: longer uploads aren't open everywhere) | −14 LUFS | 12%, 25%, 6%, 16% | mp4 |
| YouTube thumbnail | 16:9 (1280×720), at least 640 wide | — | — | 0, 15%, 0, 20% (the video's length, bottom right) | JPEG or PNG, under 2 MB |

- **Hard rules** are the platform's own (the Shorts limit is on YouTube's
  help pages); checks can block on them.
- **Soft rules** are where sources disagree, or the limit is about reach;
  the conservative figure is used, and checks warn.
- **−14 LUFS** is what playback is widely measured to be evened to; the
  platforms don't publish it.
- **The covered areas** are approximate, and kept generous.

Each target records when it was checked and where from (`checked`,
`sources`); last checked 2026-12-03.

## A board's target

A board can name one (`target` in `project.json`); otherwise its shape
says: a wide video is for YouTube, a vertical one for Shorts, a 16:9
design for a thumbnail, and anything else has none. jove sets one with
`set_target` ("make it for TikTok"), and is told the rules with the
board, so a Short is made under three minutes with its text clear of the
buttons.

## Next

- ✓ Checks that read them: shape, length, safe area, loudness, the
  thumbnail's legibility (checks.md).
- Publishing to them: architecture.md, "Next: publish and learn".
- ✓ Extras beside the export (`src/shared/extras.ts`): for YouTube and
  Shorts a captions file (`<name>.srt`, the words that are left, in the
  cut's time); for YouTube chapters for the description (`<name>
  chapters.txt`, from the sections jove saved, by YouTube's rules: the
  first at 0:00, at least three, each ten seconds or more).
- ✓ A design exported over its target's file limit (a YouTube thumbnail:
  2 MB) goes as a JPEG at the best quality that fits (`fitPicture`).
- Export by target for video: the platform's preferred size and bitrate
  in one step (today the board's shape and the chosen preset decide).
- More: Instagram's feed (4:5), a podcast's audio, X, LinkedIn.
