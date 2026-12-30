import fs from "node:fs";
import path from "node:path";

const MIME_BY_EXTENSION = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function referenceToDataUrl(reference, index) {
  const value = String(reference || "").trim();
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) {
    return { name: `参考图${index + 1}`, dataUrl: value };
  }
  const filePath = value.replace(/^["']|["']$/g, "");
  if (!filePath || !path.isAbsolute(filePath)) {
    throw new Error(`参考图 ${index + 1} 必须是绝对文件路径或图片 Data URL`);
  }
  const extension = path.extname(filePath).toLowerCase();
  const mime = MIME_BY_EXTENSION[extension];
  if (!mime) {
    throw new Error(`参考图 ${index + 1} 格式不受支持：${extension || "无扩展名"}`);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error(`参考图 ${index + 1} 不是文件：${filePath}`);
  if (stat.size > 10 * 1024 * 1024) {
    throw new Error(`参考图 ${index + 1} 超过 10 MB 限制`);
  }
  return {
    kind: "localFile",
    name: path.basename(filePath),
    size: stat.size,
    bytes: stat.size,
    type: mime,
    mime,
    path: path.resolve(filePath),
  };
}

export default async (args, { service }) => {
  const references = Array.isArray(args?.references)
    ? args.references.map(referenceToDataUrl)
    : [];
  return service("qwenImageDraft").prepareDraft({
    ...args,
    references,
  });
};
