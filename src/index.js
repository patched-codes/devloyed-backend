const express = require("express");
const cors = require("cors");
const { createJob, getJob } = require("./jobs");
const { runPipeline } = require("./pipeline");

const app = express();
app.use(cors());
app.use(express.json());

app.post("/request", (req, res) => {
  const { prompt, repoUrl, apiKey } = req.body;

  if (!prompt || !repoUrl) {
    return res.status(400).json({ error: "prompt and repoUrl are required" });
  }

  if (apiKey !== process.env.WIDGET_API_KEY) {
    return res.status(401).json({ error: "invalid api key" });
  }

  const job = createJob({ prompt, repoUrl });

  runPipeline(job).catch((err) => {
    console.error(`Pipeline failed for job ${job.id}:`, err);
  });

  res.json({ jobId: job.id, status: job.status });
});

app.get("/status/:jobId", (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: "job not found" });
  }
  res.json({
    jobId: job.id,
    status: job.status,
    deployUrl: job.deployUrl || null,
    logs: job.logs,
    error: job.error || null,
  });
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
  console.log(`Backend listening on :${PORT}`);
});
