import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const appDirectory = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(appDirectory, "../../public/brand/android-chrome-512x512.png");
const destination = path.join(appDirectory, "build", "icons");

function pngChunk(type, png) {
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, "ascii");
  header.writeUInt32BE(png.length + 8, 4);
  return Buffer.concat([header, png]);
}

export async function createWindowsIcon(pngBySize) {
  const entries = [16, 32, 48, 256].map(size => {
    const png = pngBySize.get(size);
    if (!png) throw new Error("DESKTOP_ICON_PNG_SIZE_MISSING");
    return { size, png };
  });
  const directory = Buffer.alloc(6 + entries.length * 16);
  directory.writeUInt16LE(0, 0);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(entries.length, 4);
  let offset = directory.length;
  entries.forEach(({ size, png }, index) => {
    const at = 6 + index * 16;
    directory.writeUInt8(size === 256 ? 0 : size, at);
    directory.writeUInt8(size === 256 ? 0 : size, at + 1);
    directory.writeUInt8(0, at + 2);
    directory.writeUInt8(0, at + 3);
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([directory, ...entries.map(entry => entry.png)]);
}

export async function createMacIcon(pngBySize) {
  const types = new Map([[16, "icp4"], [32, "icp5"], [64, "icp6"], [128, "ic07"], [256, "ic08"], [512, "ic09"], [1024, "ic10"]]);
  const chunks = [];
  for (const [size, type] of types) {
    const png = pngBySize.get(size);
    if (!png) throw new Error("DESKTOP_ICON_PNG_SIZE_MISSING");
    chunks.push(pngChunk(type, png));
  }
  const payload = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write("icns", 0, 4, "ascii");
  header.writeUInt32BE(payload.length + 8, 4);
  return Buffer.concat([header, payload]);
}

export async function generateDesktopIcons({ imagePath = source, outputDirectory = destination } = {}) {
  const image = await readFile(imagePath);
  await mkdir(outputDirectory, { recursive: true });
  const sizes = [16, 32, 48, 64, 128, 256, 512, 1024];
  const pngBySize = new Map();
  for (const size of sizes) {
    pngBySize.set(size, await sharp(image)
      .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer());
  }
  await Promise.all([
    writeFile(path.join(outputDirectory, "averidi-dashboard.ico"), await createWindowsIcon(pngBySize)),
    writeFile(path.join(outputDirectory, "averidi-dashboard.icns"), await createMacIcon(pngBySize)),
    writeFile(path.join(outputDirectory, "averidi-dashboard.png"), pngBySize.get(512))
  ]);
  return { outputDirectory, windows: "averidi-dashboard.ico", mac: "averidi-dashboard.icns" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  generateDesktopIcons().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error("DESKTOP_ICON_GENERATION_FAILED");
    process.exitCode = 1;
  });
}
