(function (root) {
  "use strict";

  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const cells = Array.from({ length: 81 }, (_, index) => index);
  const row = index => Math.floor(index / 9);
  const column = index => index % 9;
  const box = index => Math.floor(row(index) / 3) * 3 + Math.floor(column(index) / 3);
  const cellName = index => `R${row(index) + 1}C${column(index) + 1}`;
  const groups = (kind, locate) => digits.map(number => ({
    name: `${kind} ${number}`,
    cells: cells.filter(index => locate(index) === number - 1)
  }));
  const rows = groups("row", row);
  const columns = groups("column", column);
  const boxes = groups("box", box);
  const units = [...rows, ...columns, ...boxes];
  const peers = cells.map(index => [...new Set([
    ...rows[row(index)].cells, ...columns[column(index)].cells, ...boxes[box(index)].cells
  ])].filter(peer => peer !== index));

  function inspect(values, excluded) {
    const issues = new Set();
    const candidates = cells.map(index => values[index] ? [] : digits.filter(digit =>
      !excluded[index]?.includes(digit) && !peers[index].some(peer => values[peer] === digit)
    ));
    for (const unit of units) {
      for (const digit of digits) {
        const placed = unit.cells.filter(index => values[index] === digit);
        if (placed.length > 1) placed.forEach(index => issues.add(index));
        if (!placed.length && !unit.cells.some(index => candidates[index].includes(digit))) {
          unit.cells.filter(index => !values[index]).forEach(index => issues.add(index));
        }
      }
    }
    cells.filter(index => !values[index] && !candidates[index].length).forEach(index => issues.add(index));
    return { candidates, issues, empty: cells.filter(index => !values[index]).length };
  }

  function* nakedSingles(candidates) {
    for (const index of cells) {
      if (candidates[index].length !== 1) continue;
      const [digit] = candidates[index];
      yield { placement: { index, digit }, sources: [],
        reason: `${digit} is the only candidate in ${cellName(index)}.` };
    }
  }

  function* hiddenSingles(candidates) {
    for (const unit of units) {
      for (const digit of digits) {
        const matches = unit.cells.filter(index => candidates[index].includes(digit));
        if (matches.length !== 1) continue;
        const [index] = matches;
        yield { placement: { index, digit }, sources: unit.cells,
          reason: `${cellName(index)} is the only cell in ${unit.name} that can take ${digit}.` };
      }
    }
  }

  function* nakedPairs(candidates) {
    for (const unit of units) {
      const pairs = new Map();
      for (const index of unit.cells) {
        if (candidates[index].length !== 2) continue;
        const key = candidates[index].join("");
        if (!pairs.has(key)) pairs.set(key, []);
        pairs.get(key).push(index);
      }
      for (const sources of pairs.values()) {
        if (sources.length !== 2) continue;
        const pair = candidates[sources[0]];
        const removals = unit.cells.filter(index => !sources.includes(index)).flatMap(index =>
          pair.filter(digit => candidates[index].includes(digit)).map(digit => ({ index, digit }))
        );
        if (!removals.length) continue;
        yield { sources, removals,
          reason: `${sources.map(cellName).join(" and ")} reserve ${pair.join(" and ")} in ${unit.name}.` };
      }
    }
  }

  function* pointingPairs(candidates) {
    for (const unit of boxes) {
      for (const digit of digits) {
        const sources = unit.cells.filter(index => candidates[index].includes(digit));
        if (sources.length < 2 || sources.length > 3) continue;
        for (const [lines, locate] of [[rows, row], [columns, column]]) {
          const line = lines[locate(sources[0])];
          if (!sources.every(index => line.cells.includes(index))) continue;
          const removals = line.cells.filter(index =>
            !unit.cells.includes(index) && candidates[index].includes(digit)
          ).map(index => ({ index, digit }));
          if (!removals.length) continue;
          yield { sources, removals,
            reason: `All candidates for ${digit} in ${unit.name} lie in ${line.name}.` };
        }
      }
    }
  }

  function* claimingCandidates(candidates) {
    for (const line of [...rows, ...columns]) {
      for (const digit of digits) {
        const sources = line.cells.filter(index => candidates[index].includes(digit));
        if (sources.length < 2 || sources.length > 3) continue;
        const boxIndex = box(sources[0]);
        if (!sources.every(index => box(index) === boxIndex)) continue;
        const unit = boxes[boxIndex];
        const removals = unit.cells.filter(index =>
          !line.cells.includes(index) && candidates[index].includes(digit)
        ).map(index => ({ index, digit }));
        if (!removals.length) continue;
        yield { sources, removals,
          reason: `Every spot for ${digit} in ${line.name} lies in ${unit.name}. That line must place its ${digit} inside the box, so remove ${digit} from the other cells in ${unit.name}.` };
      }
    }
  }

  function* hiddenPairs(candidates) {
    for (const unit of units) {
      const pairs = new Map();
      for (const digit of digits) {
        const positions = unit.cells.filter(index => candidates[index].includes(digit));
        if (positions.length !== 2) continue;
        const key = positions.join(",");
        if (!pairs.has(key)) pairs.set(key, { sources: positions, digits: [] });
        pairs.get(key).digits.push(digit);
      }
      for (const { sources, digits: pair } of pairs.values()) {
        if (pair.length !== 2) continue;
        const removals = sources.flatMap(index => candidates[index]
          .filter(digit => !pair.includes(digit)).map(digit => ({ index, digit })));
        if (!removals.length) continue;
        yield { sources, removals,
          reason: `In ${unit.name}, ${pair.join(" and ")} can only go in ${sources.map(cellName).join(" and ")}. Remove the other candidates from those two cells.` };
      }
    }
  }

  const lineOrientations = [
    { bases: rows, covers: columns, coverIndex: column },
    { bases: columns, covers: rows, coverIndex: row }
  ];

  function* xWings(candidates) {
    for (const { bases, covers, coverIndex } of lineOrientations) {
      for (const digit of digits) {
        const byPositions = new Map();
        for (const base of bases) {
          const positions = base.cells.filter(index => candidates[index].includes(digit));
          if (positions.length !== 2) continue;
          const key = positions.map(coverIndex).join(",");
          if (!byPositions.has(key)) byPositions.set(key, []);
          byPositions.get(key).push({ base, positions });
        }
        for (const matches of byPositions.values()) {
          if (matches.length !== 2) continue;
          const [first, second] = matches;
          const sources = [...first.positions, ...second.positions];
          const crossed = first.positions.map(index => covers[coverIndex(index)]);
          const removals = crossed.flatMap(cover => cover.cells
            .filter(index => !sources.includes(index) && candidates[index].includes(digit))
            .map(index => ({ index, digit })));
          if (!removals.length) continue;
          yield { sources, removals,
            reason: `In ${first.base.name} and ${second.base.name}, ${digit} can only go in ${crossed.map(cover => cover.name).join(" and ")}. Each of the crossed lines must get its ${digit} in a corner of the X-Wing, so remove ${digit} from the other cells in those lines.` };
        }
      }
    }
  }

  function* finnedXWings(candidates) {
    for (const { bases, covers, coverIndex } of lineOrientations) {
      for (const digit of digits) {
        const lines = bases.map(base => ({
          base, positions: base.cells.filter(index => candidates[index].includes(digit))
        }));
        const plainLines = lines.filter(({ positions }) => positions.length === 2);
        const finnedLines = lines.filter(({ positions }) => positions.length > 2);
        for (const plain of plainLines) {
          const aligned = plain.positions.map(coverIndex);
          for (const finned of finnedLines) {
            const corners = finned.positions.filter(index => aligned.includes(coverIndex(index)));
            if (corners.length !== 2) continue;
            const fins = finned.positions.filter(index => !aligned.includes(coverIndex(index)));
            const finBox = box(fins[0]);
            if (!fins.every(index => box(index) === finBox) ||
                !corners.some(index => box(index) === finBox)) continue;
            const unit = boxes[finBox];
            const removals = unit.cells.filter(index =>
              aligned.includes(coverIndex(index)) && !finned.base.cells.includes(index) &&
              !plain.base.cells.includes(index) && candidates[index].includes(digit)
            ).map(index => ({ index, digit }));
            if (!removals.length) continue;
            const crossed = aligned.map(index => covers[index].name).join(" and ");
            const finNames = fins.map(cellName).join(" and ");
            yield { sources: [...plain.positions, ...finned.positions], removals,
              reason: `${plain.base.name} and ${finned.base.name} form an X-Wing on ${digit} across ${crossed} unless ${digit} goes in a fin at ${finNames}. The X-Wing would clear the marked candidates, and a ${digit} in any fin would also clear them because they share ${unit.name}.` };
          }
        }
      }
    }
  }

  function* skyscrapers(candidates) {
    for (const { bases, covers, coverIndex } of lineOrientations) {
      for (const digit of digits) {
        const pairs = bases.map(base => ({
          base, positions: base.cells.filter(index => candidates[index].includes(digit))
        })).filter(({ positions }) => positions.length === 2);
        for (const [index, first] of pairs.entries()) {
          for (const second of pairs.slice(index + 1)) {
            const aligned = first.positions.map(coverIndex)
              .filter(line => second.positions.some(cell => coverIndex(cell) === line));
            if (aligned.length !== 1) continue;
            const [sharedLine] = aligned;
            const sources = [...first.positions, ...second.positions];
            const [roofA, roofB] = sources.filter(cell => coverIndex(cell) !== sharedLine);
            const removals = peers[roofA].filter(cell =>
              !sources.includes(cell) && peers[roofB].includes(cell) && candidates[cell].includes(digit)
            ).map(index => ({ index, digit }));
            if (!removals.length) continue;
            yield { sources, removals,
              reason: `${first.base.name} and ${second.base.name} each have two spots for ${digit}, with one spot from each in ${covers[sharedLine].name}. There can only be one ${digit} on that shared line, so at least one of ${cellName(roofA)} and ${cellName(roofB)} must contain ${digit}. Remove ${digit} from cells that see both.` };
          }
        }
      }
    }
  }

  function* twoStringKites(candidates) {
    for (const digit of digits) {
      const pairsIn = lines => lines.map(line => ({
        line, positions: line.cells.filter(index => candidates[index].includes(digit))
      })).filter(({ positions }) => positions.length === 2);
      const columnPairs = pairsIn(columns);
      for (const { line: rowLine, positions: rowPair } of pairsIn(rows)) {
        for (const { line: columnLine, positions: columnPair } of columnPairs) {
          const sources = [...rowPair, ...columnPair];
          if (new Set(sources).size !== 4) continue;
          for (const [offset, nearRow] of rowPair.entries()) {
            for (const [columnOffset, nearColumn] of columnPair.entries()) {
              if (box(nearRow) !== box(nearColumn)) continue;
              const farRow = rowPair[1 - offset];
              const farColumn = columnPair[1 - columnOffset];
              const removals = peers[farRow].filter(index =>
                !sources.includes(index) && peers[farColumn].includes(index) && candidates[index].includes(digit)
              ).map(index => ({ index, digit }));
              if (!removals.length) continue;
              yield { sources, removals,
                reason: `${rowLine.name} and ${columnLine.name} each have two spots for ${digit}. ${cellName(nearRow)} and ${cellName(nearColumn)} share ${boxes[box(nearRow)].name}, so they cannot both be ${digit}. At least one far end, ${cellName(farRow)} or ${cellName(farColumn)}, must be ${digit}. Remove ${digit} from cells that see both far ends.` };
            }
          }
        }
      }
    }
  }

  function* xyWings(candidates) {
    for (const pivot of cells) {
      if (candidates[pivot].length !== 2) continue;
      const [x, y] = candidates[pivot];
      const wings = peers[pivot].filter(index => candidates[index].length === 2);
      for (const first of wings) {
        const firstDigits = candidates[first];
        if (!firstDigits.includes(x) || firstDigits.includes(y)) continue;
        const z = firstDigits.find(digit => digit !== x);
        for (const second of wings) {
          const secondDigits = candidates[second];
          if (!secondDigits.includes(y) || !secondDigits.includes(z)) continue;
          const sources = [pivot, first, second];
          const removals = peers[first].filter(index =>
            index !== pivot && peers[second].includes(index) && candidates[index].includes(z)
          ).map(index => ({ index, digit: z }));
          if (!removals.length) continue;
          yield { sources, removals,
            reason: `${cellName(pivot)} can be ${x} or ${y}. If it is ${x}, ${cellName(first)} must be ${z}. If it is ${y}, ${cellName(second)} must be ${z}. Any cell that sees both wings can drop ${z}.` };
        }
      }
    }
  }

  function* wWings(candidates) {
    const wings = cells.filter(index => candidates[index].length === 2);
    const links = new Map(digits.map(digit => [digit, units.map(unit => ({
      unit, positions: unit.cells.filter(index => candidates[index].includes(digit))
    })).filter(({ positions }) => positions.length === 2)]));
    for (const [index, first] of wings.entries()) {
      const pair = candidates[first];
      for (const second of wings.slice(index + 1)) {
        if (!candidates[second].every(digit => pair.includes(digit))) continue;
        for (const linked of pair) {
          const excluded = pair.find(digit => digit !== linked);
          for (const { unit, positions: [a, b] } of links.get(linked)) {
            if ([a, b].includes(first) || [a, b].includes(second)) continue;
            const connected = (peers[first].includes(a) && peers[second].includes(b)) ||
              (peers[first].includes(b) && peers[second].includes(a));
            if (!connected) continue;
            const removals = peers[first].filter(index =>
              peers[second].includes(index) && candidates[index].includes(excluded)
            ).map(index => ({ index, digit: excluded }));
            if (!removals.length) continue;
            yield { sources: [first, second, a, b], removals,
              reason: `${cellName(first)} and ${cellName(second)} each have candidates ${pair.join(" and ")}. The only spots for ${linked} in ${unit.name} are ${cellName(a)} and ${cellName(b)}, and each wing sees a different spot. Whichever spot takes ${linked} forces its wing to be ${excluded}. Remove ${excluded} from cells that see both wings.` };
          }
        }
      }
    }
  }

  function* alternatingInferenceChains(candidates) {
    const byCell = candidates.map((options, index) => options.map(digit => ({
      index, digit, id: index * 9 + digit - 1, strong: [], weak: []
    })));
    const nodes = byCell.flat();
    function addStrong(pair) {
      if (pair.length !== 2) return;
      const [a, b] = pair;
      if (a.strong.includes(b)) return;
      a.strong.push(b);
      b.strong.push(a);
    }
    byCell.forEach(addStrong);
    for (const unit of units) {
      for (const digit of digits) {
        addStrong(unit.cells.flatMap(index => byCell[index].filter(node => node.digit === digit)));
      }
    }
    const starts = nodes.filter(node => node.strong.length);
    if (!starts.length) return;
    for (const node of nodes) {
      node.weak = [
        ...byCell[node.index].filter(other => other !== node),
        ...peers[node.index].flatMap(index => byCell[index].filter(other => other.digit === node.digit))
      ];
    }

    // Limit hints to chains short enough to follow on the board.
    const maxLinks = 11;
    const deductions = new Map();
    for (const start of starts) {
      const neighbors = new Set(start.weak);
      const queue = [{ node: start, length: 0, previous: null }];
      const seen = new Set([start.id * 2]);
      for (const entry of queue) {
        if (entry.length === maxLinks) continue;
        const length = entry.length + 1;
        const arrivalIsStrong = length % 2 === 1;
        const nextNodes = arrivalIsStrong ? entry.node.strong : entry.node.weak;
        for (const end of nextNodes) {
          const key = end.id * 2 + Number(arrivalIsStrong);
          if (seen.has(key)) continue;
          seen.add(key);
          const link = { node: end, length, previous: entry };
          queue.push(link);
          if (!arrivalIsStrong || length < 3 || end.id <= start.id) continue;
          const targets = end.weak.filter(candidate => neighbors.has(candidate));
          if (!targets.length) continue;
          const removalsKey = targets.map(node => node.id).sort((a, b) => a - b).join(",");
          if ((deductions.get(removalsKey)?.length ?? Infinity) <= length) continue;
          const path = [];
          for (let cursor = link; cursor; cursor = cursor.previous) path.push(cursor.node);
          path.reverse();
          const describe = ({ digit, index }) => `${digit} in ${cellName(index)}`;
          const chain = path.map((node, index) => index
            ? ` — ${index % 2 ? "strong" : "weak"} — ${describe(node)}`
            : describe(node)).join("");
          deductions.set(removalsKey, {
            length,
            sources: [...new Set(path.map(node => node.index))],
            removals: targets.map(({ index, digit }) => ({ index, digit })),
            reason: `${chain}. At least one end of this chain must be true. Cross out candidates that conflict with both ends.`
          });
        }
      }
    }
    yield* [...deductions.values()].sort((a, b) => a.length - b.length);
  }

  const techniques = [
    { id: "naked-single", name: "Naked single", find: nakedSingles },
    { id: "hidden-single", name: "Hidden single", find: hiddenSingles },
    { id: "naked-pair", name: "Naked pair", find: nakedPairs },
    { id: "pointing", name: "Pointing pair or triple", find: pointingPairs },
    { id: "claiming", name: "Claiming candidates", find: claimingCandidates },
    { id: "hidden-pair", name: "Hidden pair", find: hiddenPairs },
    { id: "x-wing", name: "X-Wing", find: xWings },
    { id: "finned-x-wing", name: "Finned X-Wing", find: finnedXWings },
    { id: "skyscraper", name: "Skyscraper", find: skyscrapers },
    { id: "two-string-kite", name: "2-String Kite", find: twoStringKites },
    { id: "xy-wing", name: "XY-Wing", find: xyWings },
    { id: "w-wing", name: "W-Wing", find: wWings },
    { id: "aic", name: "Alternating Inference Chain (AIC)", find: alternatingInferenceChains }
  ];

  function eliminate(candidates, removals) {
    const result = candidates.slice();
    for (const { index, digit } of removals) {
      result[index] = (result[index] || []).filter(candidate => candidate !== digit);
    }
    return result;
  }

  function check(candidates, technique) {
    let firstElimination = null;
    const singles = grid => [...nakedSingles(grid), ...hiddenSingles(grid)];
    const placementKey = ({ placement }) => `${placement.index}:${placement.digit}`;
    let existing;
    for (const result of technique.find(candidates)) {
      if (result.placement) return result;
      existing ??= new Set(singles(candidates).map(placementKey));
      const updated = eliminate(candidates, result.removals);
      const revealed = singles(updated).find(move => !existing.has(placementKey(move)));
      if (revealed) return {
        ...result, placement: revealed.placement, reason: `${result.reason} ${revealed.reason}`
      };
      firstElimination ??= result;
    }
    return firstElimination;
  }

  function analyzeSolutions(values) {
    if (inspect(values, []).issues.size) return { count: 0 };
    const grid = values.slice();
    const fullMask = 0b1111111110;
    const masks = [Array(9).fill(0), Array(9).fill(0), Array(9).fill(0)];
    const memberships = cells.map(index => [row(index), column(index), box(index)]);
    function toggle(index, bit) {
      memberships[index].forEach((unit, kind) => { masks[kind][unit] ^= bit; });
    }
    cells.forEach(index => { if (grid[index]) toggle(index, 1 << grid[index]); });
    let remaining = 50000;
    let solution;
    function search(limit) {
      if (--remaining < 0) return null;
      let best = -1;
      let options = [];
      for (const index of cells) {
        if (grid[index]) continue;
        const [r, c, b] = memberships[index];
        const available = fullMask & ~(masks[0][r] | masks[1][c] | masks[2][b]);
        if (!available) return 0;
        const choices = digits.filter(digit => available & (1 << digit));
        if (best < 0 || choices.length < options.length) {
          best = index;
          options = choices;
          if (choices.length === 1) break;
        }
      }
      if (best < 0) {
        solution ??= grid.slice();
        return 1;
      }
      let count = 0;
      for (const digit of options) {
        grid[best] = digit;
        const bit = 1 << digit;
        toggle(best, bit);
        const found = search(limit - count);
        toggle(best, bit);
        grid[best] = 0;
        if (found === null) return null;
        count += found;
        if (count >= limit) break;
      }
      return count;
    }
    const count = search(2);
    return count === 1 ? { count, solution } : { count };
  }

  function isSavedGame(game) {
    const validGrid = grid => Array.isArray(grid) && grid.length === 81 &&
      grid.every(value => value === 0 || digits.includes(value));
    const validLists = lists => Array.isArray(lists) && lists.length <= 81 &&
      lists.every(list => list === null || (Array.isArray(list) && list.length <= 9 &&
        list.every(digit => digits.includes(digit))));
    return [1, 2].includes(game?.version) && validGrid(game.values) && validGrid(game.puzzle) &&
      [game.excluded, game.manualExcluded, game.version === 1 ? game.customCandidates : game.pencilMarks].every(validLists) &&
      Array.isArray(game.applied) && game.applied.length <= 81 &&
      game.applied.every(index => Number.isInteger(index) && index >= 0 && index < 81);
  }

  const api = { cells, digits, cellName, inspect, techniques, check, analyzeSolutions, isSavedGame };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Sudoku = api;
})(globalThis);
