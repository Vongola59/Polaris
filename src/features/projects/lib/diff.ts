export type DiffKind = "context" | "add" | "remove";

export interface DiffLine {
  kind: DiffKind;
  text: string;
  oldNumber: number | null;
  newNumber: number | null;
}

export interface DiffStats {
  additions: number;
  deletions: number;
}

/**
 * 行级 diff：先掐掉公共前后缀，再对中间段做 LCS。
 *
 * 为什么不直接上完整 LCS：一个 2000 行的文件会生成 400 万个格子，
 * 浏览器里既占内存又卡。工程里 99% 的改动是局部的，掐掉前后缀后
 * 中间通常只有几十行，LCS 的成本可以忽略。
 *
 * 中间段仍然过大时退化成「整段删除 + 整段新增」：不精确，但不会卡死。
 */
const MAX_LCS_CELLS = 400_000;

export const computeLineDiff = (before: string, after: string): DiffLine[] => {
  // 空内容按 0 行处理；末尾换行不额外产生一行。
  // 否则 "".split("\n") 会多出一个空行，新建/清空文件时会显示假的增删。
  const toLines = (content: string): string[] => {
    if (content === "") return [];
    const normalized = content.endsWith("\n")
      ? content.slice(0, -1)
      : content;
    return normalized.split("\n");
  };

  const oldLines = toLines(before);
  const newLines = toLines(after);

  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] ===
      newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const middleOld = oldLines.slice(prefix, oldLines.length - suffix);
  const middleNew = newLines.slice(prefix, newLines.length - suffix);

  const result: DiffLine[] = [];

  for (let index = 0; index < prefix; index += 1) {
    result.push({
      kind: "context",
      text: oldLines[index],
      oldNumber: index + 1,
      newNumber: index + 1,
    });
  }

  if (middleOld.length * middleNew.length > MAX_LCS_CELLS) {
    middleOld.forEach((text, index) => {
      result.push({
        kind: "remove",
        text,
        oldNumber: prefix + index + 1,
        newNumber: null,
      });
    });

    middleNew.forEach((text, index) => {
      result.push({
        kind: "add",
        text,
        oldNumber: null,
        newNumber: prefix + index + 1,
      });
    });
  } else {
    const oldCount = middleOld.length;
    const newCount = middleNew.length;

    // dp[i][j] = middleOld[i..] 与 middleNew[j..] 的 LCS 长度
    const dp: Uint32Array[] = Array.from(
      { length: oldCount + 1 },
      () => new Uint32Array(newCount + 1)
    );

    for (let i = oldCount - 1; i >= 0; i -= 1) {
      for (let j = newCount - 1; j >= 0; j -= 1) {
        dp[i][j] =
          middleOld[i] === middleNew[j]
            ? dp[i + 1][j + 1] + 1
            : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    let i = 0;
    let j = 0;

    while (i < oldCount && j < newCount) {
      if (middleOld[i] === middleNew[j]) {
        result.push({
          kind: "context",
          text: middleOld[i],
          oldNumber: prefix + i + 1,
          newNumber: prefix + j + 1,
        });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        result.push({
          kind: "remove",
          text: middleOld[i],
          oldNumber: prefix + i + 1,
          newNumber: null,
        });
        i += 1;
      } else {
        result.push({
          kind: "add",
          text: middleNew[j],
          oldNumber: null,
          newNumber: prefix + j + 1,
        });
        j += 1;
      }
    }

    while (i < oldCount) {
      result.push({
        kind: "remove",
        text: middleOld[i],
        oldNumber: prefix + i + 1,
        newNumber: null,
      });
      i += 1;
    }

    while (j < newCount) {
      result.push({
        kind: "add",
        text: middleNew[j],
        oldNumber: null,
        newNumber: prefix + j + 1,
      });
      j += 1;
    }
  }

  for (let index = 0; index < suffix; index += 1) {
    const oldIndex = oldLines.length - suffix + index;
    const newIndex = newLines.length - suffix + index;

    result.push({
      kind: "context",
      text: oldLines[oldIndex],
      oldNumber: oldIndex + 1,
      newNumber: newIndex + 1,
    });
  }

  return result;
};

export const getDiffStats = (lines: DiffLine[]): DiffStats =>
  lines.reduce<DiffStats>(
    (stats, line) => {
      if (line.kind === "add") stats.additions += 1;
      if (line.kind === "remove") stats.deletions += 1;
      return stats;
    },
    { additions: 0, deletions: 0 }
  );