import { createApp } from "./app.mjs";

const port = Number(process.env.PORT || 8787);
const { server } = createApp({
  dataFile: process.env.AJAIA_DATA_FILE,
});

server.listen(port, () => {
  console.log(`Ajaia API listening on http://localhost:${port}`);
});
