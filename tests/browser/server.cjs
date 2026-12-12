const { createReadStream } = require("node:fs");
const { createServer } = require("node:http");
const { join } = require("node:path");

const root = join(__dirname, "..", "..");
const files = {
  "/": ["index.html", "text/html"],
  "/index.html": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/history.js": ["history.js", "text/javascript"],
  "/raster.js": ["raster.js", "text/javascript"],
  "/styles.css": ["styles.css", "text/css"],
  "/sample.md": ["sample.md", "text/plain"],
};

createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  if (pathname === "/redirect-image") {
    response.writeHead(302, { Location: "/redirect-destination.png" }).end();
    return;
  }
  if (!Object.hasOwn(files, pathname)) {
    response.writeHead(404).end();
    return;
  }
  const [file, type] = files[pathname];
  response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` });
  createReadStream(join(root, file)).pipe(response);
}).listen(Number(process.env.PLAYWRIGHT_PORT), "127.0.0.1");
