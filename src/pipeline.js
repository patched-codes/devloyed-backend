const { execFile } = require("child_process");
const { promisify } = require("util");
const path = require("path");
const fs = require("fs/promises");
const os = require("os");
const exec = promisify(execFile);

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPO_URL = process.env.REPO_URL;
const MAIN_BRANCH = process.env.MAIN_BRANCH || "main";
const VERCEL_TOKEN = process.env.VERCEL_TOKEN;
const VERCEL_ORG_ID = process.env.VERCEL_ORG_ID;
const VERCEL_PROJECT_ID = process.env.VERCEL_PROJECT_ID;
const REPO_DIR = path.join(os.tmpdir(), "devloyed-repo");
const LOG_DIR = process.env.LOG_DIR || path.join(os.tmpdir(), "devloyed-logs");
const GEMINI_DIR = path.join(os.homedir(), ".gemini");

function run(cmd, args, opts = {}) {
  return exec(cmd, args, {
    timeout: 600_000,
    maxBuffer: 10 * 1024 * 1024,
    ...opts,
  });
}

function getAuthenticatedRepoUrl() {
  const url = new URL(REPO_URL);
  url.username = "x-access-token";
  url.password = GITHUB_TOKEN;
  return url.toString();
}

function geminiEnv() {
  return { ...process.env, GEMINI_API_KEY };
}

async function getSessionsDir() {
  const projectsFile = path.join(GEMINI_DIR, "projects.json");
  try {
    const data = JSON.parse(await fs.readFile(projectsFile, "utf-8"));
    const projectName = data.projects?.[REPO_DIR];
    if (projectName) {
      return path.join(GEMINI_DIR, "tmp", projectName, "chats");
    }
  } catch {}
  return null;
}

async function getSessionFiles() {
  const dir = await getSessionsDir();
  if (!dir) return [];
  try {
    const files = await fs.readdir(dir);
    return files
      .filter((f) => f.startsWith("session-") && f.endsWith(".json"))
      .sort()
      .map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

let warmupSessionContent = null;
let warmupSessionFilename = null;

async function cloneRepo() {
  await fs.rm(REPO_DIR, { recursive: true, force: true }).catch(() => {});
  await run("git", [
    "clone",
    "--branch",
    MAIN_BRANCH,
    getAuthenticatedRepoUrl(),
    REPO_DIR,
  ]);
  await run("git", ["config", "user.email", "devloyed@bot"], {
    cwd: REPO_DIR,
  });
  await run("git", ["config", "user.name", "devloyed"], { cwd: REPO_DIR });
}

async function warmup() {
  console.log("Warming up: cloning repository...");
  await fs.mkdir(LOG_DIR, { recursive: true });
  await cloneRepo();

  console.log("Warming up: running Gemini to understand the codebase...");
  const warmupPrompt =
    "Explore all the code in src/app. that's where all the code is";

  const { stdout, stderr } = await run(
    "gemini",
    ["-y", "-p", warmupPrompt, "-o", "stream-json"],
    { cwd: REPO_DIR, timeout: 600_000, env: geminiEnv() },
  );

  const logFile = path.join(LOG_DIR, "warmup.log");
  await fs.writeFile(logFile, [stdout, stderr].filter(Boolean).join("\n"));
  console.log(`Warmup transcript written to ${logFile}`);

  const sessions = await getSessionFiles();
  if (sessions.length > 0) {
    const warmupFile = sessions[0];
    warmupSessionContent = await fs.readFile(warmupFile, "utf-8");
    warmupSessionFilename = path.basename(warmupFile);
    console.log(`Warmup session saved: ${warmupSessionFilename}`);
  }

  await fs.rm(REPO_DIR, { recursive: true, force: true }).catch(() => {});
  console.log("Warmup complete.");
}

async function restoreWarmupSession() {
  if (!warmupSessionContent || !warmupSessionFilename) return;

  const sessionsDir = await getSessionsDir();
  if (!sessionsDir) return;

  const files = await fs.readdir(sessionsDir).catch(() => []);
  for (const f of files) {
    if (f.startsWith("session-") && f.endsWith(".json")) {
      await fs.unlink(path.join(sessionsDir, f)).catch(() => {});
    }
  }

  await fs.writeFile(
    path.join(sessionsDir, warmupSessionFilename),
    warmupSessionContent,
  );
}

async function runPipeline(prompt, attachment) {
  try {
    await fs.mkdir(LOG_DIR, { recursive: true });
    console.log("Cloning repository...");
    await cloneRepo();

    if (warmupSessionContent) {
      await restoreWarmupSession();
    }

    if (attachment) {
      const ext = path.extname(attachment.originalname) || ".png";
      const refPath = path.join(REPO_DIR, `_devloyed_reference${ext}`);
      await fs.writeFile(refPath, attachment.buffer);
      console.log(`Attachment saved: _devloyed_reference${ext}`);
    }

    console.log("Running Gemini CLI...");
    const resultFile = path.join(REPO_DIR, ".devloyed-result.json");
    const attachmentLine = attachment
      ? `\nThe user also attached an image as visual reference. Read the file "_devloyed_reference${path.extname(attachment.originalname) || ".png"}" in the repo root to see it.`
      : "";
    const geminiPrompt = [
      `You are modifying a codebase. The user requested: "${prompt}"${attachmentLine}`,
      `Make the minimal changes needed to implement this request. Keep it simple, don't overthink.`,
      `Do not delete or break existing functionality.`,
      `Do NOT run git commit or git push. Only make the file changes.`,
      `When you are done, write a JSON file at: ${resultFile}`,
      `The JSON must have these exact keys:`,
      `  "files" - array of file paths (relative to repo root) that you created or modified`,
      `  "commitMessage" - a short descriptive commit message for the changes`,
      `Example: {"files": ["src/app.js", "README.md"], "commitMessage": "Add welcome banner to homepage"}`,
    ].join("\n");

    const geminiArgs = [
      "-y",
      "-p",
      geminiPrompt,
      "-o",
      "stream-json",
      "-m",
      "gemini-3-flash-preview",
    ];
    if (warmupSessionContent && !attachment) {
      geminiArgs.push("--resume", "1");
    }

    const { stdout: geminiOut, stderr: geminiErr } = await run(
      "gemini",
      geminiArgs,
      { cwd: REPO_DIR, timeout: 600_000, env: geminiEnv() },
    );

    const transcript = [geminiOut, geminiErr].filter(Boolean).join("\n");
    const logFile = path.join(LOG_DIR, `${Date.now()}.log`);
    await fs.writeFile(logFile, transcript);
    console.log(`Gemini transcript written to ${logFile}`);

    let result;
    try {
      const raw = await fs.readFile(resultFile, "utf-8");
      result = JSON.parse(raw);
    } catch {
      const err = new Error(
        "Gemini did not produce a valid .devloyed-result.json file",
      );
      err.transcript = transcript;
      throw err;
    }

    if (!result.files?.length) {
      const err = new Error("Gemini reported no changed files");
      err.transcript = transcript;
      throw err;
    }

    console.log("Committing and pushing...");
    await run("git", ["add", ...result.files], { cwd: REPO_DIR });
    await run("git", ["commit", "-m", result.commitMessage], {
      cwd: REPO_DIR,
    });
    await run("git", ["pull", "--rebase", "origin", MAIN_BRANCH], {
      cwd: REPO_DIR,
    });
    await run("git", ["push", "origin", MAIN_BRANCH], { cwd: REPO_DIR });

    const { stdout } = await run("git", ["rev-parse", "HEAD"], {
      cwd: REPO_DIR,
    });
    const commitId = stdout.trim();

    console.log("Deploying to Vercel...");
    const vercelEnv = {
      ...process.env,
      VERCEL_ORG_ID,
      VERCEL_PROJECT_ID,
    };
    const vercelToken = ["--token", VERCEL_TOKEN];

    const { stdout: deployOut } = await run(
      "vercel",
      ["deploy", "--prod", "--yes", ...vercelToken],
      { cwd: REPO_DIR, timeout: 300_000, env: vercelEnv },
    );
    const deployUrl = deployOut.trim();
    console.log(`Deployed to Vercel: ${deployUrl}`);

    console.log(`Done. Commit: ${commitId}`);
    return {
      commitId,
      commitMessage: result.commitMessage,
      transcript,
      deployUrl,
    };
  } finally {
    await fs.rm(REPO_DIR, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { warmup, runPipeline };
