import { cp, access } from "node:fs/promises";
import { spawn } from "node:child_process";
try {
  await access(".next/standalone/server.js");
  await cp(".next/static", ".next/standalone/.next/static", {
    recursive: true,
  });
  await cp("public", ".next/standalone/public", { recursive: true });
  const server = spawn(process.execPath, [".next/standalone/server.js"], {
    stdio: "inherit",
    env: {
      ...process.env,
      HOSTNAME: "0.0.0.0",
      PORT: process.env.PORT || "3000",
    },
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => server.kill(signal));
  server.on("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  server.on("exit", (code) => {
    process.exitCode = code || 0;
  });
} catch {
  console.error(
    "本番ビルドがありません。先に npm run build を実行してください。",
  );
  process.exitCode = 1;
}
