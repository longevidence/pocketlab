# Pocket Lab

Pocket Lab turns short updates from research agents into a tiny animated office. Watch the team search for evidence, run tests and pin findings to a board. Each viewer draws its own robots. The research keeps running in its original terminal.

![Three robots working on an example from the Longevidence Challenge](preview.png)

## Try the demo

```sh
gh repo clone longevidence/pocket-lab
cd pocket-lab
```

Open `index.html` in a browser. The demo runs offline with local fonts, sprites and sounds.

## Floating Mac app

Build the app on your Mac with a recent Swift compiler and macOS SDK. It uses AppKit and the system WebKit view.

```sh
./build-mac.sh
open 'Pocket Lab.app'
```

Drag the title bar to move the window. The pin or **⌘P** toggles always-on-top. Resizing the mosaic vertically reveals longer summaries. Click a room to see its most recent update, **Board** for the goal and findings, or the list beside the speaker for the full activity log. Pause and rewind affect only the display. Play jumps back to live updates.

## Watch from another computer

On the computer doing research, run the following command with Python 3.10+ and Tailscale running.

```sh
python3 lab.py serve --tailscale
```

On another device signed into the same Tailscale account, open the printed URL in a browser. On a Mac with Pocket Lab installed, press **⌘K** or choose **Window → Connect to Computer**. Paste the URL or enter the host's Tailscale name or IPv4 address. The app remembers the host, reconnects automatically and offers **Use This Mac** to switch back. To use a custom port, start the server with `--port 9000` and enter `research-mac:9000` in the viewer.

The read-only server binds the host's Tailscale IPv4 address on port 8766. It accepts the local device and untagged peers with the same Tailscale user ID. Tailnet rules must allow that connection. The server refreshes its device list on demand every 30 seconds. Stop a foreground server with Ctrl+C.

Viewers receive the CLI update history, dated progress summaries and room status. Each viewer polls every 2.5 seconds and uses its own playback controls. A quiet poll transfers only response headers. For a loopback-only test use `python3 lab.py serve --rooms`.

## Independent research rooms

The Mac app and room server read `status.json` and `events.log` in each of five supported Longevidence job folders. Set `POCKET_LAB_RUN` to a directory containing `itp`, `regen`, `time`, `synergy` or `pqasd`. By default they use the latest `recognition-YYYYMMDD` folder under `~/.local/state/longevidence/`, falling back to `rooms/` there.

Each status file holds a phase and an ISO timestamp, for example `{"phase":"running","heartbeat":"2026-01-02T03:04:05Z"}`. The app marks active jobs offline after 30 seconds without a heartbeat. Each progress line starts with a timestamp and a space followed by a sentence, for example `2026-01-02T03:04:05Z I found three matching rows.` The green dot shows activity and the time marks the last written update. Animation and finding labels are estimates from that update. See `rooms.js` for the room names and default goals.

## Robots and workstations

Miso wears round glasses. Pip has twin cable ponytails and a hover drive. Moss rolls on tracks under a green crest. Dot has a single lens and a propeller, and Bolt has blue headphones and a lightning fringe. Each of the five research rooms has its own robot. The shared CLI room uses Miso, Pip and Moss.

Robots search on laptops on the left, think on the rug, post charts at the board, test on the right and write at the front. Each gets a separate spot and equipment when several are doing the same thing. They can pass through each other on the way.

## Hook up another agent

The Pocket Lab room plays an example until the first CLI update. Miso leads the team. Pip and Moss are slots for subagents. The CLI records their work as it happens. Use Python 3.10+ on macOS, Linux or WSL with the standard library.

```sh
python3 lab.py goal "Can we reproduce the report?"
python3 lab.py miso assign "Find the source tables." --to pip
python3 lab.py pip search "Reading the original release." --why "We need the same data."
python3 lab.py miso assign "Run the checks." --to moss
python3 lab.py moss test "Running the test suite."
python3 lab.py pip finding "All input rows match."
python3 lab.py miso think "Comparing the two reports."
python3 lab.py miso write "Recording the differences."
python3 lab.py miso done "The reports match."
```

Use a short public update in the agent’s own words. Each call appends a timestamped event to `~/.longevidence/pocket-lab.jsonl`. A new `goal` clears the previous run. For a separate file set `POCKET_LAB_LOG` to the same absolute path for the CLI and viewer. To pass a custom environment to the Mac app, launch `"Pocket Lab.app/Contents/MacOS/PocketLab"` directly.

## Browser and Docker

Open `index.html` for the demo. Run `python3 lab.py serve` for the local CLI viewer. Use [the full view](http://127.0.0.1:8765/?live) or [a compact view](http://127.0.0.1:8765/?live&compact). The server exposes the UI and the CLI events over read-only HTTP.

To run the viewer in Docker after recording the first goal, mount the CLI event file and publish the port on loopback. Agents running on the host can keep updating the same file.

```sh
docker run --rm -p 127.0.0.1:8765:8765 \
  -v "$PWD:/lab:ro" \
  -v "$HOME/.longevidence/pocket-lab.jsonl:/events.jsonl:ro" \
  -e POCKET_LAB_LOG=/events.jsonl \
  python:3.13-slim python3 /lab/lab.py serve --docker
```

## Offline replay

```sh
python3 lab.py export > replay.html
python3 lab.py export --demo > demo.html
```

The first file includes every summary and reason from the current CLI run. The demo stages a team conversation around the [Aging Trial Calculator](https://longevidence.org/challenge/w/16) and [independent review](https://longevidence.org/challenge/w/34). It opens midway through the run. Drag the timeline left to see the first assignment.

## Development checks

```sh
python3 -m unittest test_lab
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node check.cjs
```

The browser checks use temporary records. They exercise the CLI, playback, export, room switching, separate viewers and reconnects. Node and Playwright are development tools only.

Jersey 10 and Nunito ship with their SIL Open Font Licenses in this folder.
