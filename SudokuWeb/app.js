"use strict";

const { cells, digits, cellName, inspect, techniques, check } = Sudoku;
const example = "530070000600195000098000060800060003400803001700020006060000280000419005000080079";
const hardExample = "100007090030020008009600500005300900010080002600004000300000010040000007007000300";
const get = id => document.getElementById(id);
const pointOutButton = get("point-out");
const applyButton = get("apply");
const clearHintButton = get("clear-hint");
const history = [];
let state = { values: Array.from(example, Number), excluded: [], applied: [] };
let view;
let deduction = null;
let revealed = false;
let selectedCell = null;
let selectedTechnique = techniques[0];
let evaluatedState;
let results;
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
    if (selectedTechnique === technique) return;
    selectedTechnique = technique;
    resetDeduction();
    showResult("Technique selected", "Select Check technique to continue.");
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
    const lastDigit = input.value.match(/[0-9]/g)?.at(-1);
    const digit = input.value && lastDigit === undefined ? state.values[index] : Number(lastDigit ?? 0);
    if (state.values[index] === digit) {
      input.value = digit || "";
      return;
    }
    const values = state.values.slice();
    values[index] = digit;
    selectedCell = index;
    update({ values, excluded: [], applied: state.applied.filter(cell => cell !== index) },
      "Board updated", "Check a technique against the new board.");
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

function render() {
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
  const editing = get("edit-notes").checked;
  const showNotes = get("notes").checked || editing;
  get("candidate-help").hidden = !editing;
  const preview = revealed ? deduction : null;
  const selectedDigit = state.values[selectedCell];
  grid.forEach(({ cell, input, notes, marks }, index) => {
    const value = state.values[index] || "";
    if (input.value !== String(value)) input.value = value;
    const candidates = view.candidates[index];
    const removals = preview?.removals?.filter(item => item.index === index) ?? [];
    cell.classList.toggle("source", Boolean(preview?.sources.includes(index)));
    cell.classList.toggle("removal", removals.length > 0);
    cell.classList.toggle("target", preview?.placement?.index === index);
    cell.classList.toggle("issue", view.issues.has(index));
    cell.classList.toggle("applied", state.applied.includes(index));
    cell.classList.toggle("match", Boolean(selectedDigit) && value === selectedDigit);
    cell.classList.toggle("selected-match", Boolean(selectedDigit) && index === selectedCell);
    cell.classList.toggle("edit-candidates", editing && !value);
    input.readOnly = editing;
    input.tabIndex = editing ? -1 : 0;
    input.setAttribute("aria-invalid", String(view.issues.has(index)));
    input.setAttribute("aria-description", !value && showNotes ? `Candidates: ${candidates.join(", ") || "none"}` : "");
    notes.hidden = Boolean(value) || !showNotes;
    notes.setAttribute("aria-hidden", String(!editing));
    marks.forEach((mark, offset) => {
      const digit = digits[offset];
      const present = candidates.includes(digit);
      const editable = editing && present;
      mark.textContent = present ? digit : "";
      mark.disabled = !editable;
      if (editable) {
        mark.setAttribute("aria-label", `Remove candidate ${digit} in ${cellName(index)}`);
      } else {
        mark.removeAttribute("aria-label");
      }
      mark.classList.toggle("removed", removals.some(item => item.digit === digit));
    });
  });
  get("board-status").textContent = view.issues.size ? "The board has a conflict. Check the marked cells."
    : view.empty ? `${view.empty} empty ${view.empty === 1 ? "cell" : "cells"}` : "Puzzle complete.";
  get("check").disabled = Boolean(view.issues.size) || !view.empty;
  get("undo").disabled = !history.length;
  pointOutButton.hidden = !deduction || revealed;
  applyButton.hidden = !deduction || !revealed;
  clearHintButton.hidden = !deduction || !revealed;
  if (preview) applyButton.textContent = preview.placement ? "Solve this step" : "Apply eliminations";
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
  if (!get("edit-notes").checked || !view.candidates[index].includes(digit)) return;
  const manualExcluded = state.manualExcluded?.slice() ?? [];
  manualExcluded[index] = [...(manualExcluded[index] ?? []), digit];
  update({ ...state, manualExcluded }, `Removed candidate ${digit} in ${cellName(index)}`,
    "Technique availability reflects your candidate changes.");
}

function replaceBoard(values) {
  selectedCell = null;
  update({ values, excluded: [], applied: [] }, "Board ready", "Choose a technique and check for a step.");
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
get("edit-notes").addEventListener("change", render);
get("undo").addEventListener("click", () => {
  state = history.pop();
  resetDeduction();
  showResult("Step undone", "Check a technique against the restored board.");
  render();
});
get("check").addEventListener("click", () => {
  resetDeduction();
  deduction = results.get(selectedTechnique);
  if (!deduction) showResult("No step found", `${selectedTechnique.name} has no available deduction on this board.`);
  else showResult("This technique works", "Select Point it out to see the deduction.");
  render();
});

clearHintButton.addEventListener("click", () => {
  if (!revealed) return;
  revealed = false;
  showResult("This technique works", "Select Point it out to see the deduction.");
  render();
  pointOutButton.focus();
});

pointOutButton.addEventListener("click", () => {
  if (!deduction || revealed) return;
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
  update({ ...state, values, excluded, applied }, title, "Check another technique to continue.");
  get("check").focus();
});

if (new URLSearchParams(window.location.search).get("puzzle") === "hard") {
  state.values = Array.from(hardExample, Number);
}
showResult("No technique checked", "Choose a technique, load an example, or clear the board to enter your own.");
render();
