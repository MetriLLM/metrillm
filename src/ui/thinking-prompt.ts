import chalk from "chalk";
import { askLine } from "./submitter-prompt.js";
import { stdin as input, stdout as output } from "node:process";

/**
 * Prompt the user to enable thinking mode (y/N).
 * Returns `true` if the user opted in, `false` otherwise.
 */
export async function promptThinkingMode(): Promise<boolean> {
  if (!input.isTTY || !output.isTTY) return false;

  const answer = await askLine(
    chalk.cyan("?") + chalk.bold(" Enable thinking mode?") + chalk.dim(" (y/N) ")
  );
  return answer?.trim().toLowerCase() === "y";
}
