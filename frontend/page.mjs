import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizePath } from "vite";

export function reactPage({ title, entry, stylesheet }) {
  const index = normalizePath(fileURLToPath(new URL("./index.html", import.meta.url)));
  const html = "<!doctype html>\n" + renderToStaticMarkup(
    h("html", { lang: "vi" },
      h("head", null,
        h("meta", { charSet: "UTF-8" }),
        h("meta", { name: "viewport", content: "width=device-width, initial-scale=1.0" }),
        h("meta", { name: "description", content: "Phát hành, quản lý và xác minh bảng điểm sinh viên trên blockchain." }),
        h("link", { rel: "icon", type: "image/png", href: "/favicon.png" }),
        h("title", null, title),
        stylesheet && h("link", { rel: "stylesheet", href: stylesheet })
      ),
      h("body", null,
        h("div", { id: "root" }),
        entry && h("script", { type: "module", src: entry })
      )
    )
  );

  return {
    name: "transcript-react-page",
    resolveId(id) {
      if (normalizePath(id) === index) return index;
    },
    load(id) {
      if (id === index) return html;
    },
    configureServer(server) {
      // Vite chuyển yêu cầu trang về /index.html sau khi xử lý API và tài nguyên.
      return () => server.middlewares.use(async (req, res, next) => {
        if (req.url !== "/index.html" || !["GET", "HEAD"].includes(req.method)) return next();
        try {
          const page = await server.transformIndexHtml(req.url, html, req.originalUrl);
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
          res.end(page);
        } catch (error) {
          next(error);
        }
      });
    }
  };
}
