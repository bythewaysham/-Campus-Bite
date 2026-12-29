import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { pathToFileURL } from "node:url";
import { prisma } from "../src/db.js";
import {
  resetOwnerPassword,
  ResetOwnerError,
} from "../src/owner_password_reset.js";

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      reject(new Error("Run this command from an interactive Render Shell."));
      return;
    }

    stdout.write(prompt);
    const previousRawMode = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";

    const restoreTerminal = () => {
      stdin.off("data", onData);
      stdin.setRawMode(previousRawMode);
      stdout.write("\n");
    };
    const onData = (chunk) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          restoreTerminal();
          reject(new Error("Password reset cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          restoreTerminal();
          resolve(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else if (character >= " ") {
          value += character;
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const terminal = createInterface({ input: stdin, output: stdout });
  let email;
  try {
    email = await terminal.question("Owner account email: ");
  } finally {
    terminal.close();
  }
  const password = await readHidden("New password (input hidden): ");
  const confirmation = await readHidden(
    "Confirm new password (input hidden): ",
  );
  if (password !== confirmation) {
    throw new ResetOwnerError("The passwords do not match.");
  }
  await resetOwnerPassword({ db: prisma, email, password });
  console.info("Owner password reset. Sign in with the new password.");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main();
  } catch (error) {
    console.error(
      error instanceof ResetOwnerError
        ? error.message
        : error instanceof Error
          ? "Owner password reset failed due to a backend/database error. Check the Render Shell configuration."
          : "Owner password reset failed due to an unknown error.",
    );
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
