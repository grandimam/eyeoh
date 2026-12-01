# Bundled tools

A packaged eyeoh carries its own copies of the tools it runs, so it works
without Homebrew and finds them even when opened from the Dock. `npm run dist`
copies `resources/bin/<arch>/` into the app as `Contents/Resources/bin/`.

Put these in `arm64/` and `x64/`, built for that CPU and executable:

| File | What for |
|---|---|
| `ffmpeg` | Proxies, shot detection, silences, loudness, export |
| `ffprobe` | Reading a video's details |
| `whisper-cli` | The transcript (from whisper.cpp), from milestone 1 |

Use static builds, so they don't depend on libraries the user's machine may not
have. ffmpeg needs libx264 (proxies and export) and the usual filters
(`ebur128`, `loudnorm`, `afftdn`, `silencedetect`); the common static builds
have them all. The binaries aren't committed (see `.gitignore`).

While developing, eyeoh uses these if they're here and otherwise looks for the
tools on your PATH.
