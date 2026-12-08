// Copies the built Pit Click page (../index.html, made by build.mjs) into the desktop app.
// Pit Click 2 uses the computer's own system font, so there is nothing to download or bundle.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const appDir = path.join(root, "app");
fs.mkdirSync(appDir, { recursive: true });
const html = fs.readFileSync(path.join(root, "..", "index.html"), "utf8");
fs.writeFileSync(path.join(appDir, "index.html"), html);
console.log("Prepared app/index.html");
