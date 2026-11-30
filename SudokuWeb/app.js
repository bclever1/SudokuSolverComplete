"use strict";

const { cells, digits, cellName, inspect, techniques, check, analyzeSolutions, isSavedGame } = Sudoku;
const example = "530070000600195000098000060800060003400803001700020006060000280000419005000080079";
const hardExample = "100007090030020008009600500005300900010080002600004000300000010040000007007000300";
const get = id => document.getElementById(id);
const pointOutButton = get("point-out");
const applyButton = get("apply");
const clearHintButton = get("clear-hint");
const history = [];
const startingGrid = new URLSearchParams(window.location.search).get("puzzle") === "hard" ? hardExample : example;
const startingValues = Array.from(startingGrid, Number);
let state = { values: startingValues, puzzle: startingValues, excluded: [], applied: [] };
let view;
let deduction = null;
let revealed = false;
let selectedCell = null;
let selectedTechnique = techniques[0];
let evaluatedState;
let results;
const puzzleAnalyses = new WeakMap();
let progressValues;
let progressPuzzle;
let candidateEntryCell = null;
let candidateEntryState;
const savedBoards = new WeakMap();
let namedSaves = false;
let listedPuzzle;
let choosingTrial = false;
let trial = null;
const techniqueRows = techniques.map(technique => {
  const row = document.createElement("li");
  const indicator = document.createElement("input");
  indicator.type = "checkbox";
  indicator.disabled = true;
  indicator.setAttribute("aria-hidden", "true");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = technique.name;
  button.addEventListener("click", () => {
    selectedTechnique = technique;
    resetDeduction();
    showTechniqueAvailability();
    render();
  });
  row.append(indicator, button);
  get("techniques").append(row);
  return { technique, row, indicator, button };
});

const grid = cells.map(index => {
  const cell = document.createElement("div");
  cell.className = "cell";
  const notes = document.createElement("div");
  notes.className = "notes";
  const marks = digits.map(digit => {
    const mark = notes.appendChild(document.createElement("button"));
    mark.type = "button";
    mark.addEventListener("click", () => removeCandidate(index, digit));
    return mark;
  });
  const input = document.createElement("input");
  input.inputMode = "numeric";
  input.autocomplete = "off";
  input.setAttribute("aria-label", cellName(index));
  input.addEventListener("focus", () => input.select());
  input.addEventListener("click", () => {
    selectedCell = index;
    render();
  });
  input.addEventListener("input", () => {
    if (choosingTrial || trial) {
      input.value = state.values[index] || "";
      return;
    }
    const lastDigit = input.value.match(/[0-9]/g)?.at(-1);
    const digit = input.value && lastDigit === undefined ? state.values[index] : Number(lastDigit ?? 0);
    if (state.values[index] === digit) {
      input.value = digit || "";
      return;
    }
    const values = state.values.slice();
    values[index] = digit;
    selectedCell = index;
    const excluded = state.values[index] ? [] : state.excluded;
    update({ ...state, values, excluded, applied: state.applied.filter(cell => cell !== index) },
      "Board updated", "Choose an available technique to continue.");
  });
  input.addEventListener("keydown", event => {
    const row = Math.floor(index / 9);
    const column = index % 9;
    const neighbors = {
      ArrowUp: row > 0 ? index - 9 : index,
      ArrowDown: row < 8 ? index + 9 : index,
      ArrowLeft: column > 0 ? index - 1 : index,
      ArrowRight: column < 8 ? index + 1 : index
    };
    if (!Object.hasOwn(neighbors, event.key)) return;
    event.preventDefault();
    selectedCell = neighbors[event.key];
    grid[selectedCell].input.focus();
    render();
  });
  cell.append(notes, input);
  get("board").append(cell);
  return { cell, input, marks, notes };
});

function showResult(title, reason) {
  get("result-title").textContent = title;
  get("reason").textContent = reason;
}

function showTechniqueAvailability() {
  if (results.get(selectedTechnique)) {
    showResult("This technique works", "Select Point it out to see the deduction.");
  } else {
    showResult("No step found", `${selectedTechnique.name} has no available deduction on this board.`);
  }
}

function originalPuzzleAnalysis() {
  if (!puzzleAnalyses.has(state.puzzle)) puzzleAnalyses.set(state.puzzle, analyzeSolutions(state.puzzle));
  return puzzleAnalyses.get(state.puzzle);
}

function renderProgress() {
  if (progressValues === state.values && progressPuzzle === state.puzzle) return;
  progressValues = state.values;
  progressPuzzle = state.puzzle;
  get("puzzle-check-result").textContent = "";
  const { solution } = originalPuzzleAnalysis();
  const filled = state.values.filter(Boolean).length;
  if (!solution) {
    const complete = filled === 81 && !inspect(state.values, []).issues.size;
    get("progress").value = complete ? 81 : 0;
    get("progress-text").textContent = complete ? "81 of 81 correct" : `${filled} filled · correctness unverified`;
    return;
  }
  const correct = cells.filter(index => state.values[index] === solution[index]).length;
  get("progress").value = correct;
  get("progress-text").textContent = `${correct} of 81 correct`;
}

function render() {
  renderProgress();
  if (listedPuzzle !== state.puzzle) {
    listedPuzzle = state.puzzle;
    get("game-name").value = savedBoards.get(state.puzzle)?.name ?? "";
  }
  if (evaluatedState !== state) {
    evaluatedState = state;
    const excluded = cells.map(index => [
      ...(state.excluded[index] ?? []), ...(state.manualExcluded?.[index] ?? [])
    ]);
    view = inspect(state.values, excluded);
    results = new Map(techniques.map(technique => [
      technique, view.issues.size || !view.empty ? null : check(view.candidates, technique)
    ]));
  }
  techniqueRows.forEach(({ technique, row, indicator, button }) => {
    const available = Boolean(results.get(technique));
    indicator.checked = available;
    row.classList.toggle("available", available);
    button.setAttribute("aria-pressed", String(technique === selectedTechnique));
    button.setAttribute("aria-label", `${technique.name}, ${available ? "available" : "unavailable"}`);
  });
  const editing = !choosingTrial && !trial && get("edit-notes").checked;
  const entering = !choosingTrial && !trial && get("enter-notes").checked;
  const showAutomatic = get("notes").checked || editing || choosingTrial;
  get("candidate-help").hidden = !editing;
  renderCandidateEntry(entering);
  deduction = results.get(selectedTechnique);
  const preview = revealed ? deduction : null;
  const selectedDigit = state.values[selectedCell];
  grid.forEach(({ cell, input, notes, marks }, index) => {
    const value = state.values[index] || "";
    if (input.value !== String(value)) input.value = value;
    const candidates = view.candidates[index];
    const pencilMarks = state.pencilMarks?.[index] ?? [];
    const removals = preview?.removals?.filter(item => item.index === index) ?? [];
    cell.classList.toggle("source", Boolean(preview?.sources.includes(index)));
    cell.classList.toggle("removal", removals.length > 0);
    cell.classList.toggle("target", preview?.placement?.index === index);
    cell.classList.toggle("issue", view.issues.has(index));
    cell.classList.toggle("applied", state.applied.includes(index));
    cell.classList.toggle("match", Boolean(selectedDigit) && value === selectedDigit);
    cell.classList.toggle("selected-match", Boolean(selectedDigit) && index === selectedCell);
    cell.classList.toggle("edit-candidates", editing && !value);
    cell.classList.toggle("candidate-selected", entering && !value && index === selectedCell);
    cell.classList.toggle("trial-choice", choosingTrial && index === selectedCell);
    cell.classList.toggle("trial-assumption", trial?.index === index);
    input.readOnly = editing || entering || choosingTrial || Boolean(trial);
    input.tabIndex = editing ? -1 : 0;
    input.setAttribute("aria-invalid", String(view.issues.has(index)));
    const description = [];
    if (!value && showAutomatic) description.push(`Candidates: ${candidates.join(", ") || "none"}`);
    if (!value && pencilMarks.length) description.push(`Pencil marks: ${pencilMarks.join(", ")}`);
    input.setAttribute("aria-description", description.join(". "));
    notes.hidden = Boolean(value) || (!showAutomatic && !pencilMarks.length && !removals.length);
    notes.setAttribute("aria-hidden", String(!editing));
    marks.forEach((mark, offset) => {
      const digit = digits[offset];
      const penciled = pencilMarks.includes(digit);
      const removedByHint = removals.some(item => item.digit === digit);
      const present = penciled || removedByHint || (showAutomatic && candidates.includes(digit));
      const editable = editing && present;
      mark.textContent = present ? digit : "";
      mark.disabled = !editable;
      mark.classList.toggle("pencil-mark", penciled);
      if (editable) {
        mark.setAttribute("aria-label", `Remove candidate ${digit} in ${cellName(index)}`);
      } else {
        mark.removeAttribute("aria-label");
      }
      mark.classList.toggle("removed", removedByHint);
    });
  });
  get("board-status").textContent = view.issues.size ? "The board has a conflict. Check the marked cells."
    : view.empty ? `${view.empty} empty ${view.empty === 1 ? "cell" : "cells"}` : "Puzzle complete.";
  get("undo").disabled = choosingTrial || history.length <= (trial?.historyLength ?? 0);
  pointOutButton.hidden = choosingTrial || !deduction || revealed;
  applyButton.hidden = !deduction || !revealed;
  clearHintButton.hidden = !deduction || !revealed;
  if (preview) applyButton.textContent = preview.placement ? "Solve this step" : "Apply eliminations";
  renderTrialControls();
}

function renderTrialControls() {
  const active = choosingTrial || Boolean(trial);
  const options = choosingTrial ? view.candidates[selectedCell] : null;
  const canChoose = options?.length === 2;
  const contradiction = Boolean(trial && view.issues.size);
  get("start-trial").hidden = active;
  get("start-trial").disabled = saveBusy || Boolean(view.issues.size) ||
    !view.candidates.some(options => options.length === 2);
  get("trial-options").hidden = !canChoose;
  get("cancel-trial").hidden = !active;
  get("cancel-trial").textContent = trial ? "Discard trial" : "Cancel selection";
  get("reject-trial").hidden = !contradiction;
  const status = get("trial-status");
  status.hidden = !active;
  if (canChoose) {
    status.textContent = `Choose a candidate in ${cellName(selectedCell)} to test.`;
    get("trial-first").textContent = `Try ${options[0]}`;
    get("trial-second").textContent = `Try ${options[1]}`;
  } else if (choosingTrial) {
    status.textContent = "Select an empty cell with exactly two candidates.";
  } else if (trial) {
    const assumption = `Trial assumption\u2014${cellName(trial.index)} is ${trial.digit}.`;
    status.textContent = contradiction ? `${assumption} The trial reached a contradiction.`
      : !view.empty ? `${assumption} The trial reached a complete grid.`
        : `${assumption} Apply techniques to see where it leads.`;
  }
  get("puzzle-progress").hidden = Boolean(trial);
  for (const id of ["example", "hard-example", "clear", "edit-notes", "enter-notes", "check-puzzle"]) {
    get(id).disabled = active;
  }
  get("puzzle-entry").hidden = active;
  if (!saveBusy) {
    for (const button of [saveGameButton, resumeGameButton, saveCopyButton]) button.disabled = active;
  }
}

function beginTrial(offset) {
  const options = view.candidates[selectedCell];
  if (!choosingTrial || options?.length !== 2) return;
  const digit = options[offset];
  trial = { board: state, historyLength: history.length, index: selectedCell, digit };
  choosingTrial = false;
  const values = state.values.slice();
  values[selectedCell] = digit;
  state = { ...state, values };
  resetDeduction();
  showResult("Trial started", "Choose an available technique to continue.");
  render();
  get("cancel-trial").focus();
}

function endTrial(reject = false) {
  if (reject && (!trial || !view.issues.size)) return;
  if (!trial && !choosingTrial) return;
  const previous = trial;
  choosingTrial = false;
  trial = null;
  if (previous) {
    state = previous.board;
    history.length = previous.historyLength;
  }
  if (reject) {
    const { index, digit } = previous;
    const excluded = state.excluded.slice();
    excluded[index] = [...(excluded[index] ?? []), digit];
    update({ ...state, excluded }, `Ruled out ${digit} in ${cellName(index)}`,
      "The trial led to a contradiction. The other candidate is now a naked single.");
  } else {
    resetDeduction();
    showResult(previous ? "Trial discarded" : "Trial canceled", "Choose an available technique to continue.");
    render();
  }
  get("start-trial").focus();
}

function resetDeduction() {
  deduction = null;
  revealed = false;
}

function update(next, title, message) {
  history.push(state);
  state = next;
  resetDeduction();
  showResult(title, message);
  render();
}

function removeCandidate(index, digit) {
  if (choosingTrial || trial || !get("edit-notes").checked || state.values[index]) return;
  const pencilMarks = state.pencilMarks?.slice() ?? [];
  const wasPenciled = pencilMarks[index]?.includes(digit);
  const wasCandidate = view.candidates[index].includes(digit);
  if (!wasPenciled && !wasCandidate) return;
  if (wasPenciled) pencilMarks[index] = pencilMarks[index].filter(mark => mark !== digit);
  const manualExcluded = state.manualExcluded?.slice() ?? [];
  if (wasCandidate) manualExcluded[index] = [...(manualExcluded[index] ?? []), digit];
  const label = wasCandidate ? "candidate" : "pencil mark";
  update({ ...state, manualExcluded, pencilMarks }, `Removed ${label} ${digit} in ${cellName(index)}`,
    wasCandidate ? "Technique availability reflects your candidate changes." : "Your pencil marks were updated.");
}

function renderCandidateEntry(entering) {
  const index = entering && selectedCell !== null && !state.values[selectedCell] ? selectedCell : null;
  get("candidate-entry").hidden = !entering;
  get("candidate-prompt").hidden = index !== null;
  get("candidate-controls").hidden = index === null;
  if (candidateEntryCell === index && candidateEntryState === state) return;
  candidateEntryCell = index;
  candidateEntryState = state;
  get("candidate-error").textContent = "";
  if (index === null) return;
  get("candidate-label").textContent = `Pencil marks for ${cellName(index)}`;
  get("candidate-text").value = (state.pencilMarks?.[index] ?? []).join("");
}

function savePencilMarks(marks) {
  if (choosingTrial || trial) return;
  const index = candidateEntryCell;
  const pencilMarks = state.pencilMarks?.slice() ?? [];
  if ((pencilMarks[index] ?? []).join("") === marks.join("")) return;
  pencilMarks[index] = marks;
  update({ ...state, pencilMarks }, marks.length ? "Pencil marks saved" : "Pencil marks cleared", cellName(index));
}

function replaceBoard(values) {
  if (choosingTrial || trial) return;
  selectedCell = null;
  update({ values, puzzle: values, excluded: [], applied: [] }, "Board ready", "Choose an available technique to continue.");
}

get("example").addEventListener("click", () => replaceBoard(Array.from(example, Number)));
get("hard-example").addEventListener("click", () => replaceBoard(Array.from(hardExample, Number)));
get("clear").addEventListener("click", () => replaceBoard(Array(81).fill(0)));
const puzzleText = get("puzzle-text");
const puzzleError = get("puzzle-error");
puzzleText.addEventListener("input", () => {
  puzzleError.textContent = "";
  puzzleText.removeAttribute("aria-invalid");
});
get("puzzle-form").addEventListener("submit", event => {
  event.preventDefault();
  const lines = puzzleText.value.trim().split(/\r?\n/).map(line => line.replace(/\s/g, ""));
  const validLength = lines.length === 1 ? lines[0].length === 81
    : lines.length === 9 && lines.every(line => line.length === 9);
  const text = lines.join("");
  if (!validLength || !/^[0-9.]+$/.test(text)) {
    puzzleError.textContent = "Enter exactly 81 cells using digits and dots.";
    puzzleText.setAttribute("aria-invalid", "true");
    puzzleText.focus();
    return;
  }
  const values = Array.from(text, digit => digit === "." ? 0 : Number(digit));
  if (inspect(values, []).issues.size) {
    puzzleError.textContent = "These entries conflict with Sudoku rules. Check the grid and try again.";
    puzzleText.setAttribute("aria-invalid", "true");
    puzzleText.focus();
    return;
  }
  puzzleError.textContent = "";
  puzzleText.removeAttribute("aria-invalid");
  replaceBoard(values);
  const entry = get("puzzle-entry");
  entry.open = false;
  entry.querySelector("summary").focus();
});
get("notes").addEventListener("change", render);
get("edit-notes").addEventListener("change", () => {
  if (get("edit-notes").checked) get("enter-notes").checked = false;
  render();
});
get("enter-notes").addEventListener("change", () => {
  if (get("enter-notes").checked) get("edit-notes").checked = false;
  render();
});
get("candidate-entry").addEventListener("submit", event => {
  event.preventDefault();
  if (candidateEntryCell === null) return;
  const text = get("candidate-text").value.replace(/[\s,]/g, "");
  if (!/^[1-9]*$/.test(text)) {
    get("candidate-error").textContent = "Use digits from 1 to 9.";
    return;
  }
  get("candidate-error").textContent = "";
  savePencilMarks([...new Set(Array.from(text, Number))].sort((a, b) => a - b));
});
get("reset-candidates").addEventListener("click", () => {
  if (candidateEntryCell !== null) savePencilMarks([]);
});

const saveGameButton = get("save-game");
const resumeGameButton = get("resume-game");
const saveCopyButton = get("save-game-copy");
const saveStatus = get("save-status");
let saveBusy = false;
const savedGames = get("saved-games");
const saveKey = "sudoku.saved-game.v1";
const localSave = window.location.protocol === "file:";

function restoreGame(saved) {
  const { version, customCandidates, ...game } = saved;
  if (version === 2) return game;
  const manualExcluded = cells.map(index => {
    const prior = saved.manualExcluded[index] ?? [];
    const custom = customCandidates[index];
    return custom ? [...new Set([...prior, ...digits.filter(digit => !custom.includes(digit))])] : prior;
  });
  return { ...game, manualExcluded, pencilMarks: customCandidates };
}

async function refreshSavedGames(preferredId = savedGames.value) {
  if (localSave) return;
  const response = await fetch("/api/games");
  if (!response.ok) return;
  const { games } = await response.json();
  if (!Array.isArray(games)) return;
  namedSaves = true;
  get("game-name-control").hidden = false;
  get("saved-games-control").hidden = false;
  saveCopyButton.hidden = false;
  savedGames.replaceChildren();
  for (const { id, name } of games) {
    const option = document.createElement("option");
    option.value = String(id);
    option.textContent = name;
    savedGames.append(option);
  }
  if (games.some(game => String(game.id) === String(preferredId))) savedGames.value = String(preferredId);
}

async function useGameSave(saving, automatic = false, copy = false) {
  if (saveBusy || choosingTrial || trial) return;
  saveBusy = true;
  saveGameButton.disabled = true;
  resumeGameButton.disabled = true;
  saveCopyButton.disabled = true;
  get("start-trial").disabled = true;
  saveStatus.textContent = saving ? "Saving game…" : "Loading saved game…";
  const before = state;
  try {
    if (saving) {
      const game = {
        version: 2, values: state.values, puzzle: state.puzzle, applied: state.applied,
        excluded: state.excluded, manualExcluded: state.manualExcluded ?? [],
        pencilMarks: state.pencilMarks ?? []
      };
      if (localSave) window.localStorage.setItem(saveKey, JSON.stringify(game));
      else {
        const active = savedBoards.get(before.puzzle);
        const id = copy ? undefined : active?.id;
        const enteredName = get("game-name").value.trim();
        const name = copy && enteredName === active?.name ? "" : enteredName;
        const url = namedSaves ? (id ? `/api/games/${id}` : "/api/games") : "/api/save";
        const response = await fetch(url, {
          method: namedSaves && !id ? "POST" : "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(namedSaves ? { game, name } : game)
        });
        if (!response.ok) throw new Error("Save request failed");
        if (namedSaves) {
          const entry = await response.json();
          savedBoards.set(before.puzzle, entry);
          if (state.puzzle === before.puzzle) get("game-name").value = entry.name;
          await refreshSavedGames(entry.id).catch(() => {});
          saveStatus.textContent = `Saved ${entry.name}.`;
          return;
        }
      }
      saveStatus.textContent = localSave ? "Game saved in this browser." : "Game saved.";
      return;
    }
    let saved;
    let entry;
    if (localSave) saved = JSON.parse(window.localStorage.getItem(saveKey));
    else {
      if (automatic) await refreshSavedGames().catch(() => {});
      const url = !automatic && namedSaves && savedGames.value ? `/api/games/${savedGames.value}` : "/api/save";
      const response = await fetch(url);
      if (!response.ok) throw new Error("Load request failed");
      entry = await response.json();
      saved = entry.game;
    }
    if (!saved) saveStatus.textContent = automatic ? "" : "There’s no saved game yet.";
    else if (!isSavedGame(saved)) saveStatus.textContent = "The saved game could not be read.";
    else if (state !== before) saveStatus.textContent = "The board changed while loading. Select Resume saved game again.";
    else {
      selectedCell = null;
      const restored = restoreGame(saved);
      if (entry?.id) {
        savedBoards.set(restored.puzzle, { id: entry.id, name: entry.name });
        savedGames.value = String(entry.id);
      }
      if (automatic) {
        state = restored;
        resetDeduction();
        showResult("Saved game resumed", "Choose a technique to continue.");
        render();
      } else {
        update(restored, "Saved game resumed", "Choose a technique to continue.");
      }
      saveStatus.textContent = "Saved game resumed.";
    }
  } catch {
    saveStatus.textContent = saving ? "Couldn’t save the game. Try again." : "Couldn’t load the saved game. Try again.";
  } finally {
    saveBusy = false;
    renderTrialControls();
  }
}

saveGameButton.addEventListener("click", () => useGameSave(true));
saveCopyButton.addEventListener("click", () => useGameSave(true, false, true));
resumeGameButton.addEventListener("click", () => useGameSave(false));
get("check-puzzle").addEventListener("click", () => {
  if (choosingTrial || trial) return;
  const { solution } = originalPuzzleAnalysis();
  const filled = state.values.filter(Boolean).length;
  let message;
  if (solution) {
    const mistakes = cells.filter(index => state.values[index] && state.values[index] !== solution[index]).length;
    if (mistakes) message = mistakes === 1 ? "One filled cell is incorrect." : `${mistakes} filled cells are incorrect.`;
    else message = filled === 81 ? "Puzzle complete. All cells are correct." : "All filled cells are correct so far.";
  } else {
    const { count } = analyzeSolutions(state.values);
    if (count === 0) message = "The current entries have no valid solution.";
    else if (count === null) message = "Couldn’t verify a solution for the current entries.";
    else if (count > 1) message = "The current entries allow more than one solution.";
    else message = filled === 81 ? "Puzzle complete. All cells are correct." : "The current entries allow exactly one solution.";
  }
  get("puzzle-check-result").textContent = message;
});
get("undo").addEventListener("click", () => {
  if (choosingTrial || history.length <= (trial?.historyLength ?? 0)) return;
  state = history.pop();
  resetDeduction();
  showResult("Step undone", "Choose an available technique to continue.");
  render();
});

get("start-trial").addEventListener("click", () => {
  if (saveBusy || get("start-trial").disabled) return;
  choosingTrial = true;
  resetDeduction();
  if (view.candidates[selectedCell]?.length !== 2) {
    selectedCell = view.candidates.findIndex(options => options.length === 2);
  }
  render();
  grid[selectedCell].input.focus();
});
get("trial-first").addEventListener("click", () => beginTrial(0));
get("trial-second").addEventListener("click", () => beginTrial(1));
get("cancel-trial").addEventListener("click", () => endTrial());
get("reject-trial").addEventListener("click", () => endTrial(true));

clearHintButton.addEventListener("click", () => {
  if (!revealed) return;
  revealed = false;
  showResult("This technique works", "Select Point it out to see the deduction.");
  render();
  pointOutButton.focus();
});

pointOutButton.addEventListener("click", () => {
  if (choosingTrial || !deduction || revealed) return;
  revealed = true;
  const { placement, removals = [], reason } = deduction;
  const count = removals.length;
  const summary = count ? ` Remove ${count} ${count === 1 ? "candidate" : "candidates"}.` : "";
  const title = placement ? `Place ${placement.digit} in ${cellName(placement.index)}` : "Candidate eliminations";
  showResult(title, reason + summary);
  render();
  applyButton.focus();
});

applyButton.addEventListener("click", () => {
  if (!deduction || !revealed) return;
  const { placement, removals = [] } = deduction;
  const excluded = state.excluded.slice();
  for (const { index, digit } of removals) excluded[index] = [...(excluded[index] ?? []), digit];
  const values = state.values.slice();
  const applied = state.applied.slice();
  if (placement) {
    values[placement.index] = placement.digit;
    applied.push(placement.index);
  }
  const title = placement ? `Placed ${placement.digit} in ${cellName(placement.index)}` : "Candidates eliminated";
  update({ ...state, values, excluded, applied }, title, "Choose an available technique to continue.");
  techniqueRows.find(({ technique }) => technique === selectedTechnique).button.focus();
});

showResult("Choose a technique", "Select a highlighted technique to see its deduction.");
render();
void useGameSave(false, true);
