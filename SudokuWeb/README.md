# Sudoku Solver for the web

Open `index.html` in a browser with the other files in the same folder. The app runs in the browser without any dependencies.

Load the example or clear the board and enter your puzzle. The checkboxes in the technique list show which techniques can make progress. Choose a technique and select **Check technique** to confirm it. Select **Point it out** to see the explanation and highlighted cells. Select **Solve this step** or **Apply eliminations** to change the board. **Undo** restores the previous board and candidate eliminations. Editing a cell directly recalculates the candidates from the numbers currently on the board.

Use **Clear hint** to hide the explanation and highlights and return to **Point it out** without changing the board.

Use **Enter puzzle** to type or paste a full grid as nine lines or one 81-character line. Use `0` or `.` for blank cells, then select **Load puzzle**.

For a loaded puzzle with one solution, **Puzzle progress** counts correctly filled cells, including the starting clues. **Check puzzle** reports whether the filled cells are correct. For a grid without a verified unique solution, it checks whether the current entries admit any solutions.

Turn on **Edit candidates** and click a candidate to remove it from view and from the solver's candidate list. Use **Undo** to restore it. Turn off **Edit candidates** to enter digits again.

Turn on **Enter candidates**, select an empty cell, and type the digits you want to keep. For example, enter `257` and select **Save candidates**. The solver uses your saved list. **Use automatic candidates** restores the candidates that the board and applied techniques allow.

Select **Save game** to save the current board and candidate changes. Select **Resume saved game** to reopen the most recent save. The hosted app stores one save per signed-in account, so it can be resumed on another device. Opening the HTML file directly stores the save in that browser.

The browser engine supports naked singles, hidden singles, naked pairs, pointing pairs or triples, hidden pairs, X-Wing, and Skyscraper. For elimination techniques it looks for a pattern that immediately creates a naked or hidden single, then falls back to an elimination-only step. It applies at most one placement per step.

To add a technique, register a finder in the `techniques` array in `solver.js`. A finder yields deductions with a reason, supporting cells, and either a placement or candidate removals. The interface builds its technique list from that registry.
