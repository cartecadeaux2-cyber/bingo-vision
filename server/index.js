import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, "..", "dist");
const app = express();

app.disable("x-powered-by");
app.get("/api/health", (_req, res) => {
  res.status(200).json({ ok: true, service: "bingo-vision" });
});

if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (req.path.startsWith("/api")) return next();
    res.sendFile(path.join(dist, "index.html"), (err) => err && next(err));
  });
} else {
  app.use((req, res) => {
    if (req.path.startsWith("/api")) {
      res.status(404).json({ ok: false });
      return;
    }
    res
      .status(503)
      .type("text/plain")
      .send("Interface absente. Lancez npm run build avant npm start.");
  });
}

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`bingo-vision écoute sur ${port}`);
});
