import { createApiServer } from "./app.js";

const port = Number(process.env.API_PORT ?? 3000);
const server = createApiServer();

server.listen(port, () => {
  console.log(`api-gateway listening on ${port}`);
});
