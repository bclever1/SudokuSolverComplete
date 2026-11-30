# Sudoku Solver for the web

Open `index.html` in a browser with the other files in the same folder. The app runs in the browser without any dependencies.

Load the example or clear the board and enter your puzzle. The checkboxes in the technique list show which techniques can make progress. Choose a highlighted technique and select **Point it out** to see the explanation and highlighted cells. Select **Solve this step** or **Apply eliminations** to change the board. **Undo** restores the previous board and candidate eliminations. Editing a cell directly recalculates the candidates from the numbers currently on the board.

Use **Clear hint** to hide the explanation and highlights and return to **Point it out** without changing the board.

For **Bifurcation**, select **Choose a trial candidate**, click an empty cell with two candidates, and select the digit to try. Apply techniques on the trial board. **Discard trial** restores the game as it was. If the board reaches a contradiction, **Rule out candidate** restores the original board and eliminates the assumed digit. Trial positions cannot be saved.

Use **Enter puzzle** to type or paste a full grid as nine lines or one 81-character line. Use `0` or `.` for blank cells, then select **Load puzzle**.

For a loaded puzzle with one solution, **Puzzle progress** counts correctly filled cells, including the starting clues. **Check puzzle** reports whether the filled cells are correct. For a grid without a verified unique solution, it checks whether the current entries admit any solutions.

Turn on **Edit candidates** and click a candidate to remove it from view and from the solver's candidate list. Manual removals stay in effect as you fill in the grid. Use **Undo** to reverse a removal. Turn off **Edit candidates** to enter digits again.

Turn on **Enter candidates**, select an empty cell, and type your pencil marks. For example, enter `257` and select **Save pencil marks**. These marks are separate from the solver's candidates. Turn off **Auto candidates** to see just your own marks. **Clear pencil marks** erases your marks for the selected cell.

On KARPOV, enter a **Game name** and select **Save game**. Choose any entry under **Saved games** and select **Resume saved game** to open it. **Save game** updates the current game's slot. **Save as new** keeps a separate copy. The most recent save opens automatically on reload. The ChatGPT-hosted version and the HTML file use their existing single save.

The browser engine supports naked singles, hidden singles, naked pairs, pointing pairs or triples, claiming candidates, hidden pairs, X-Wing, Finned X-Wing, Skyscraper, 2-String Kite, XY-Wing, W-Wing, and Alternating Inference Chain (AIC). For elimination techniques it looks for a pattern that immediately creates a naked or hidden single, then falls back to an elimination-only step. It applies at most one placement per step. AIC checks open chains of up to 11 links between individual candidates.

## Run on a LAN server

With Node.js 22.13 or newer, run `node server.mjs`. The local default is `http://127.0.0.1:5152`. To open the app from another machine, set `SUDOKU_HOST` to the server's LAN IPv4 address before starting it and allow inbound TCP traffic on port 5152 from your local subnet. Use that same address in the browser. The optional `SUDOKU_PORT` and `SUDOKU_DATA` environment variables change the port and save directory.

The LAN app stores named saves in `data/games.sqlite`. On first run it imports the old `saved-game.json` as **Previous save** and keeps the original file as a backup. Devices that can reach the app share the same games. The browser and JSON API use the same address. Use `GET /api/games` to list saves, `POST /api/games` to create one, and `GET` or `PUT /api/games/{id}` to load or update it. The create and update body contains `name` and `game`.

### Install on KARPOV

From a machine with SSH access, copy the `SudokuWeb` folder to KARPOV. The SSH user is `Administrator` and the current LAN address is `192.168.50.200`. Run from an elevated PowerShell session on KARPOV with Node.js 22.13 or newer installed:

```powershell
.\Install-Sudoku.ps1 -ListenAddress 192.168.50.200
```

The installer creates a separate `SudokuSolver` scheduled task and a LAN firewall rule. Open `http://192.168.50.200:5152` from another machine to verify it. The save is stored in the installation's `data` folder.

### Watch for updates

From a clone of this repository on a Windows machine with Git, Node.js 22.13 or newer, and working noninteractive SSH and SCP access to `Administrator@192.168.50.200`, run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\SudokuWeb\Watch-Sudoku.ps1
```

Keep the watcher running to check `origin/sudoku-web` every 60 seconds. The first run checks and deploys the current branch tip. Each candidate runs on loopback with a temporary save directory before the watcher installs it on KARPOV. The watcher checks the live solver and served assets and records the commit only after those checks pass. A failed check is logged and retried on the next poll. The installer preserves the shared save.

Use `-IntervalSeconds 120` to change the poll interval, `-Once` to check and deploy at most once, or `-VerifyOnly` to smoke-test the latest commit locally without contacting KARPOV. Use a single watcher for KARPOV.

To add a technique, register a finder in the `techniques` array in `solver.js`. A finder yields deductions with a reason, supporting cells, and either a placement or candidate removals. The interface builds its technique list from that registry.
