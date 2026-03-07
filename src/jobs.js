const { v4: uuidv4 } = require("uuid");

const jobs = new Map();

function createJob({ prompt, repoUrl }) {
  const id = uuidv4().slice(0, 8);
  const job = {
    id,
    prompt,
    repoUrl,
    status: "queued",
    logs: [],
    deployUrl: null,
    error: null,
    branch: `widget/${id}`,
    serviceName: `widget-${id}`,
    createdAt: Date.now(),
  };
  jobs.set(id, job);
  return job;
}

function getJob(id) {
  return jobs.get(id) || null;
}

function updateJob(id, updates) {
  const job = jobs.get(id);
  if (!job) return null;
  Object.assign(job, updates);
  return job;
}

function addLog(id, message) {
  const job = jobs.get(id);
  if (job) {
    job.logs.push({ t: Date.now(), msg: message });
    console.log(`[${id}] ${message}`);
  }
}

module.exports = { createJob, getJob, updateJob, addLog };
