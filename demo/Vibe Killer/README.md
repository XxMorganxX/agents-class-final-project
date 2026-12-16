# Vibe Killer · Video review

Review the revised five-minute pitch and leave timestamped edits for round two. Both video cuts include the first nine changes.

## Start reviewing

1. [Download the review branch as a ZIP](https://github.com/XxMorganxX/agents-class-final-project/archive/refs/heads/codex/vibe-killer-video-review.zip) and unzip it. If you already have this branch, open `demo/Vibe Killer`.
2. Double-click **Review Vibe Killer.html**. Keep both MP4s in the same folder as the page. You can review in your browser without installing anything.
3. Choose **Narrated** for the voice-over or **Presenter** for music and click cues. Both cuts use the same timeline. **Rehearsal** opens the chapter list and speaker notes.

## Revisit the first round

**Past flags** shows the nine original notes alongside their original timestamps. Click a teal marker or a **Revised** timestamp to pause at the matching scene in the new cut. The corresponding note highlights during playback. This history works in both browser-only and server mode.

**New edits** contains only your own feedback for the revised cut. The first round stays read-only and separate from the batch you copy.

## Leave edits

Press **N** or click the prompt box to pause and pin the current time. Describe the change, then click **Add prompt** or press **⌘ Enter** on Mac or **Ctrl Enter** on Windows and Linux. For a change spanning several seconds, include the end time in the prompt.

> At 1:56, hold the two windows side by side until 2:01 so we can read the question.

Click a timestamp to revisit the moment. Use the pencil to revise a prompt. To move it, scrub to a new position and choose **Use current time**. The trash icon removes a prompt.

## Send one batch to the team

Choose **Mark batch ready**, then **Copy all prompts**. Paste the list into the team's review thread with your name. Use **Reopen batch** if you need to revise it.

Each reviewer has a separate queue. Marking a batch ready does **not** upload it or render a video. Send your list so the editor can combine everyone's notes against the revised timeline. In browser-only mode, keep using the same browser and file location, and copy your batch before clearing browser data.

## Optional local file saving

For a durable `Edit prompts.json` beside the videos, start in server mode before adding notes. This mode uses Node.js 24 with no npm dependencies. Browser-only notes and file-backed notes are separate.

- **macOS** — Double-click **Start Video Review.command**.
- **Any platform** — Open a terminal in this folder, run `node review-server.mjs`, and open [the local dashboard](http://127.0.0.1:5346/).

Keep the terminal running during review. Press **Ctrl+C** to stop the server. It listens only on your computer. You can also share the finished JSON file directly with the editor. Git ignores local reviewer files.
