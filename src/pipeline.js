const { execFile } = require("child_process");
const { promisify } = require("util");
const path = require("path");
const fs = require("fs/promises");
const os = require("os");
const { updateJob, addLog } = require("./jobs");

const exec = promisify(execFile);

const GCP_PROJECT = process.env.GCP_PROJECT;
const GCP_REGION = process.env.GCP_REGION || "us-central1";
const REGISTRY = `${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT}/widget-apps`;

function run(cmd, args, opts = {}) {
  return exec(cmd, args, {
    timeout: 300_000,
    maxBuffer: 10 * 1024 * 1024,
    ...opts,
  });
}

async function runPipeline(job) {
  const workDir = path.join(os.tmpdir(), `widget-${job.id}`);
  const image = `${REGISTRY}/${job.serviceName}:latest`;

  try {
    updateJob(job.id, { status: "cloning" });
    addLog(job.id, "Cloning repository...");

    await run("git", ["clone", "--depth", "1", job.repoUrl, workDir]);

    addLog(job.id, `Creating branch ${job.branch}`);
    await run("git", ["checkout", "-b", job.branch], { cwd: workDir });

    updateJob(job.id, { status: "coding" });
    addLog(job.id, "Running Gemini CLI to implement changes...");

    const geminiPrompt = [
      `You are modifying a web application codebase.`,
      `The user requested: "${job.prompt}"`,
      `Make the minimal changes needed to implement this request.`,
      `Do not delete or break existing functionality.`,
    ].join("\n");

    await run("gemini", ["--prompt", geminiPrompt], {
      cwd: workDir,
      timeout: 600_000,
    });

    updateJob(job.id, { status: "pushing" });
    addLog(job.id, "Committing and pushing changes...");

    await run("git", ["add", "-A"], { cwd: workDir });
    await run("git", ["commit", "-m", `widget: ${job.prompt.slice(0, 72)}`], {
      cwd: workDir,
    });
    await run("git", ["push", "origin", job.branch], { cwd: workDir });

    updateJob(job.id, { status: "building" });
    addLog(job.id, "Building container image...");

    await run("docker", ["build", "-t", image, "."], {
      cwd: workDir,
      timeout: 300_000,
    });

    addLog(job.id, "Pushing image to Artifact Registry...");
    await run("docker", ["push", image], { timeout: 300_000 });

    updateJob(job.id, { status: "deploying" });
    addLog(job.id, "Deploying to Cloud Run...");

    const { stdout: deployOutput } = await run("gcloud", [
      "run",
      "deploy",
      job.serviceName,
      "--image",
      image,
      "--project",
      GCP_PROJECT,
      "--region",
      GCP_REGION,
      "--allow-unauthenticated",
      "--quiet",
    ]);

    const urlMatch = deployOutput.match(/https:\/\/[\S]+\.run\.app/);
    const deployUrl = urlMatch
      ? urlMatch[0]
      : `https://${job.serviceName}-${GCP_PROJECT}.${GCP_REGION}.run.app`;

    updateJob(job.id, { status: "done", deployUrl });
    addLog(job.id, `Deployed at ${deployUrl}`);
  } catch (err) {
    updateJob(job.id, { status: "failed", error: err.message });
    addLog(job.id, `Failed: ${err.message}`);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { runPipeline };
