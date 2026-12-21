import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const types = {
  ".png": "image/png",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff"
};

// Chỉ phục vụ tài nguyên Vite tạo trong bộ nhớ, không mở thư mục dự án hay ghi đè dist.
export async function buildStandalonePage(title, entry) {
  const { output } = await build({
    root: fileURLToPath(new URL(".", import.meta.url)),
    configFile: false,
    publicDir: false,
    envDir: false,
    logLevel: "error",
    build: { write: false, assetsInlineLimit: 0 },
    plugins: [react(), tailwindcss(), {
      name: "transcript-standalone",
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          return html.replace(/<title>.*<\/title>/, "<title>" + title + "</title>")
            .replace("</head>", '<link rel="stylesheet" href="/src/styles/theme.css" /></head>')
            .replace(/<script\b[^>]*src="\/src\/main\.jsx"[^>]*><\/script>/,
              entry ? '<script type="module" src="' + entry + '"></script>' : "");
        }
      }
    }]
  });
  const html = output.find(file => file.fileName === "index.html").source;
  const assets = new Map(output.filter(file => types[extname(file.fileName)])
    .map(file => ["/" + file.fileName, file]));
  assets.set("/favicon.png", {
    fileName: "favicon.png",
    source: await readFile(new URL("./public/favicon.png", import.meta.url))
  });
  function serveAsset(request, response) {
    const file = assets.get(request.url);
    if (!file || request.method !== "GET") return false;
    response.writeHead(200, { "Content-Type": types[extname(file.fileName)] });
    response.end(file.type === "chunk" ? file.code : file.source);
    return true;
  }
  return { html, serveAsset };
}
