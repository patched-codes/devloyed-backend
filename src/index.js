const express = require("express");
const cors = require("cors");
const { warmup, runPipeline } = require("./pipeline");

const app = express();
app.use(cors());
app.use(express.json());

const API_KEY = process.env.API_KEY;

app.post("/request", async (req, res) => {
  const { prompt, apiKey } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: "prompt is required" });
  }

  if (apiKey !== API_KEY) {
    return res.status(401).json({ error: "invalid api key" });
  }

  try {
    const { commitId, transcript, deployUrl } = await runPipeline(prompt);
    res.json({ commitId, transcript, deployUrl });
  } catch (err) {
    console.error("Pipeline failed:", err);
    res.status(500).json({ error: err.message });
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
