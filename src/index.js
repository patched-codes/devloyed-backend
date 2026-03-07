const express = require("express");
const cors = require("cors");
const multer = require("multer");
const { warmup, runPipeline } = require("./pipeline");

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const API_KEY = process.env.API_KEY;

app.post("/request", upload.single("attachment"), async (req, res) => {
  const prompt = req.body.prompt;
  const apiKey = req.body.apiKey;
  const attachment = req.file || null;

  if (!prompt) {
    return res.status(400).json({ error: "prompt is required" });
  }

  if (apiKey !== API_KEY) {
    return res.status(401).json({ error: "invalid api key" });
  }

  try {
    const { commitId, commitMessage, transcript, deployUrl } =
      await runPipeline(prompt, attachment);
    res.json({ commitId, commitMessage, transcript, deployUrl });
  } catch (err) {
    console.error("Pipeline failed:", err);
    res
      .status(500)
      .json({ error: err.message, transcript: err.transcript || null });
  }
});

const PORT = process.env.PORT || 8080;

warmup()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Backend listening on :${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Warmup failed:", err);
    app.listen(PORT, () => {
      console.log(`Backend listening on :${PORT} (warmup failed)`);
    });
  });
