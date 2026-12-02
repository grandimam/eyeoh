# eyeoh: the brief

What eyeoh is for, who it's for, and what working with it feels like.
Every other decision (in [design.md](design.md) and the code) should be
checked against this page.

## Who

A YouTube creator who makes their own videos: talking head, tutorials,
commentary, screen recordings. Usually alone. Nobody to tell them the intro
drags, the best line is buried, or the thumbnail doesn't say anything.

## What eyeoh is

**Claude Code for YouTube videos and their assets.** A creative partner
that does the work: you say what you want, and it carries the task through
in your project, showing its plan and what it does, checking its own work,
asking you what's yours to decide.

## Like Claude Code

| Claude Code | eyeoh |
|---|---|
| A repo of code | A project folder: footage, logos, fonts, music, past thumbnails, notes |
| CLAUDE.md | EYEOH.md: the channel, its audience, its style, its rules |
| Reads and searches files | Watches, transcribes and searches footage |
| Edits files | Cuts, arranges, designs, writes titles |
| Runs tests to check its work | Renders what it made and looks at it |
| A plan and a todo list | A plan, ticked off as it works |
| Shows every tool call | Shows every action |
| Asks before risky steps | Asks before costly ones, or taste between real choices |
| Checkpoints, /rewind | Back to any step of a task |
| Your editor | The canvas: where results appear and you touch them up |
| Slash commands | Recipes: /init, /tidy, /thumbnail, /shorts, /package, and the project's own |

## Why this, and not generic AI

Notes on a video are worth nothing from something that doesn't know the
channel. Context lives in the project, the Claude Code way: EYEOH.md says
who it's for and how it looks and sounds (drafted by /init, corrected by
you, added to whenever you say "remember"), and the agent reads the
creator's own files. Every result should be grounded in that, not in
taste out of nowhere.

## A session

> **you:** Make this week's video from the three takes. Use my usual intro,
> keep it under 12 minutes, and make thumbnails.
>
> **eyeoh:** reads EYEOH.md and watches the takes; keeps the best take of
> each section; asks before cutting a tangent; adds the intro and captions;
> makes three thumbnails in the channel's style and checks each reads
> small; says what it did and what it would do next.

## Principles

- **It does the work; the creator steers.** No blank canvas, no tool hunt.
- **Context first.** EYEOH.md and the creator's files outrank generic taste.
- **Everything visible, everything reversible.** The plan and every action
  show; a whole task is one step to undo.
- **Asks only what's the creator's to decide.**
- **The creator's words.** Hook, pacing, thumbnail, Shorts; never boards,
  layers or markup.
- **Hand tools are for the last 5%.**

## What eyeoh is not

Not a general design tool or a general video editor, and not an autopilot.
The creator stays the author.

## Next

Built: the project folder (assets, EYEOH.md, /init), the agent (the whole
project, plan, search, check its work, ask, remember), recipes (/thumbnail,
/shorts, /package and the creator's own), options to compare, components the
project saves for reuse, several takes into one cut, chats kept with the
project, and checkpoints (back to any step of a task). Next:

1. **The timeline**: the dock as the cut's video and audio tracks, with the
   player's controls on the video itself.
2. **Background tasks**: let a long task run while the creator keeps working.
