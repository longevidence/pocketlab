# Pocket Lab

Pocket Lab turns short updates from research agents into a tiny animated office. Watch the team search for evidence, run tests and pin findings to a board. Each viewer draws its own robots. The research keeps running in its original terminal.

![Stick robots working on an example from the Longevidence Challenge](previews/stick-robots.png)

## Try the demo

```sh
gh repo clone longevidence/pocketlab
cd pocketlab
```

Open `index.html` in a browser. The demo runs offline with local fonts, sprites and sounds.

## Themes and model runs

**Menu → Model previews** animates three example stations. On localhost or HTTPS, use the browser’s install action to open Longevidence Lab as a standalone app. The demo works offline. Research rooms and quota settings require a connection.

Click **×** on a room or its tile to close it. Go to **Menu → Reopen rooms** to bring it back. Closing a room only hides it for this viewer. The agent keeps working and its latest updates are available when you reopen it. Demo and the live Pocket Lab room have separate controls.

[Menu](previews/menu.png) · [Mosaic](previews/rooms.png) · [Reopening a room](previews/reopen.png) · [Pixel art](preview.png)

Report a model run with `test --model`. For example, an agent can send one of these updates when it starts the corresponding work.

```sh
python3 lab.py miso test "Comparing cell simulations." --model CellGemma
python3 lab.py pip test "Reviewing predicted structures." --model AlphaFold
python3 lab.py moss test "Checking sequence scores." --model "Evo 2"
```

| Model examples | Animation |
| --- | --- |
| CellGemma | A pipette drops liquid into a dish and a magnified cell divides. |
| AlphaFold, ESMFold, OpenFold, Boltz | A hand crank winds a chain into a folded shape. |
| Evo 2, DNABERT, Nucleotide Transformer | A scanner moves along a twisting DNA strand. |

These are illustrations. Pocket Lab never starts a model or interprets its output. Other model names appear with the general testing animation. When the model field is absent, the viewer can infer a station from a test summary or a dated room update. Explicit model names take priority. Names travel with the public summary to connected viewers and offline replays.

## Floating Mac app

Build the app on your Mac with a recent Swift compiler and macOS SDK. It uses AppKit and the system WebKit view.

```sh
./build-mac.sh
open 'Pocket Lab.app'
```

Drag the title bar to move the window. Use **Menu → Keep on top** or **⌘P** to pin the window. Each room tile shows the start of its latest update. Resizing the window vertically shows more of it. Click a room to open it. The goal is on a large note beside the scene, with every update listed below it, newest first. Each update has an icon for its type. Click an update to replay the room from that point. **Menu → Research board** shows the findings. The Mac menu bar also offers **View → Theme** (⌘T), **All Rooms** (⌘1) and **Reopen Rooms** (⌘R). Pause and rewind affect only the display. Play jumps back to live updates.

## Floating Linux and Windows app

The same floating window runs on Linux and Windows with Python 3.10+ and [pywebview](https://pywebview.flowrl.com/). Windows uses the built-in WebView2 runtime. Linux uses WebKitGTK (for example `sudo apt install python3-gi gir1.2-webkit2-4.1`) or Qt (`pip install "pywebview[qt]"`).

```sh
python3 -m pip install pywebview
python3 pocketlab_app.py
```

On Windows, use `py` in place of `python3`. The app has the same menu, rooms, remote viewing and **Keep on top** as the Mac app. The shortcuts use Ctrl: **Ctrl+T** opens the menu, **Ctrl+1** shows all rooms, **Ctrl+R** reopens rooms, **Ctrl+K** connects to a computer and **Ctrl+P** pins the window. Settings are stored in `%APPDATA%\Pocket Lab` on Windows and `~/.config/pocketlab` on Linux. The window is served from a loopback-only port on the same computer.

To build a single executable for the current platform, run `python3 -m pip install pyinstaller` and then `python3 build-app.py`. The result is `dist/PocketLab` (`dist\PocketLab.exe` on Windows).

## Watch from another computer

### Docker research agents

The Longevidence launcher starts the Docker viewer on loopback port 8767 and installs a read-only host gateway. Use `curl -fsSL https://longevidence.org/challenge/go | sh -s -- links` to show the current Tailscale address and private LAN link. The gateway listens on port 8766. LAN links use plain HTTP and contain an access token. Keep them private and prefer Tailscale for untrusted networks. The forwarder reads only the Docker viewer over HTTP. It has no need for the Docker socket, research folders or login files. If Docker is down, the viewer reconnects when it returns.

Connect to the host in Pocket Lab with **⌘K**, or open `http://<tailscale-host>:8766/`. Older Mac clients display one active worker in the Pocket Lab timeline. Current clients and the browser show each agent in its own room.

### Standalone research folders

The standalone server below uses the same remote port. Run only one of the two services at a time.

On the computer doing research, run the following command with Python 3.10+ and Tailscale running.

```sh
python3 lab.py serve --tailscale
```

On another device signed into the same Tailscale account, open the printed URL in a browser. In the Pocket Lab app, press **⌘K** (Ctrl+K on Linux and Windows) or choose **Menu → Computer**. Paste the URL or enter the host's Tailscale name or IPv4 address. The app remembers the host, reconnects automatically and offers **Use this Mac** (**Use this computer** on Linux and Windows) to switch back. To use a custom port, start the server with `--port 9000` and enter `research-mac:9000` in the viewer.

The read-only server binds the host's Tailscale IPv4 address on port 8766. It accepts the local device and untagged peers with the same Tailscale user ID. Tailnet rules must allow that connection. The server refreshes its device list on demand every 30 seconds. Stop a foreground server with Ctrl+C.

Viewers receive the CLI update history, dated progress summaries and room status. Each viewer polls every 2.5 seconds and uses its own playback controls. A quiet poll transfers only response headers. For a loopback-only test use `python3 lab.py serve --rooms`.

## Independent research rooms

The Mac app and room server read `status.json` and `events.log` in each of five supported Longevidence job folders. Set `POCKET_LAB_RUN` to a directory containing `itp`, `regen`, `time`, `synergy` or `pqasd`. By default they use the latest `recognition-YYYYMMDD` folder under `~/.local/state/longevidence/`, falling back to `rooms/` there.

Each status file holds a phase and an ISO timestamp, for example `{"phase":"running","heartbeat":"2026-01-02T03:04:05Z"}`. The app marks active jobs offline after 30 seconds without a heartbeat. Each progress line starts with a timestamp and a space followed by a sentence, for example `2026-01-02T03:04:05Z I found three matching rows.` The green dot shows activity and the time marks the last written update. Animation and finding labels are estimates from that update. See `rooms.js` for the room names and default goals.

## Robots and workstations

Miso wears round glasses, Pip has twin antennae, Moss has a spiky crest, Dot has a single lens and a propeller, and Bolt wears headphones. In Pixel art, Pip hovers and Moss rolls on tracks. Each of the five research rooms has its own robot. The shared CLI room uses Miso, Pip and Moss.

Robots search on laptops on the left, think on the rug, post charts at the board, test on the right and write at the front. Each gets a separate spot and equipment when several are doing the same thing. They can pass through each other on the way.

## Hook up another agent

The first CLI update opens Pocket Lab in place of Demo. You can reopen Demo alongside it from the menu. Miso leads the team. Pip and Moss are slots for subagents. The CLI records their work as it happens. Use Python 3.10+ on macOS, Linux or Windows with the standard library.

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
python3 -m unittest test_lab test_docker_viewer test_pocketlab_app
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node check.cjs
```

The browser checks use temporary records. They exercise the CLI, playback, export, room switching, separate viewers and reconnects. Node and Playwright are development tools only.

Jersey 10, Nunito and Patrick Hand ship with their SIL Open Font Licenses in this folder.
