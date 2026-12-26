import "dotenv/config";
import { openDatabase } from "@twiggy/database";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 4000);
const db = openDatabase();
const { app } = createApp({ db });

app.listen(port, () => {
  console.log(`Twiggy Genie API listening on http://localhost:${port}`);
  console.log(`MCP Streamable HTTP endpoint: http://localhost:${port}/mcp`);
  console.log(`Health check: http://localhost:${port}/health`);
});
