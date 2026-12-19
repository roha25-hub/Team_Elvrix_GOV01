import { createServer } from "vite";
export default async function setup() {
  const server = await createServer({
    cacheDir: "node_modules/.vite-http-test",
    define: {
      "import.meta.env.VITE_USE_MOCKS": JSON.stringify("false"),
      "import.meta.env.VITE_API_BASE_URL": JSON.stringify("/api/v1"),
    },
    server: { host: "127.0.0.1", port: 5181, strictPort: true },
  });
  const demo = await createServer({
    cacheDir: "node_modules/.vite-demo",
    define: { "import.meta.env.VITE_USE_MOCKS": JSON.stringify("true") },
    server: { host: "127.0.0.1", port: 5182, strictPort: true },
  });
  await Promise.all([server.listen(), demo.listen()]);
  return async () => {
    await Promise.all([server.close(), demo.close()]);
  };
}
