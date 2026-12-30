import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { spawn } from "node:child_process";

const DASHSCOPE_PATH = "/api/v1/services/aigc/multimodal-generation/generation";
const UPLOADS_PATH = "/api/v1/uploads";
const RESULT_DOWNLOAD_TTL_MS = 24 * 60 * 60 * 1000;
const TEMPORARY_FILE_TTL_MS = 48 * 60 * 60 * 1000;
const TEMPORARY_FILE_CACHE_TTL_MS = 44 * 60 * 60 * 1000;
const DRAFT_REQUEST_KEY_PATTERN = /^[0-9a-f]{32}$/;
const PREPARED_REQUEST_LIMIT = 100;
const REFERENCE_REGISTRY_LIMIT = 1000;
const LEGACY_REQUEST_LIMIT = 16 * 1024 * 1024;
const LEGACY_FALLBACK_THRESHOLD = 15 * 1024 * 1024;
const WORKSPACE_REQUEST_LIMIT = 128 * 1024 * 1024;
const WORKSPACE_FALLBACK_THRESHOLD = 63 * 1024 * 1024;
const CUSTOM_FALLBACK_THRESHOLD = 15 * 1024 * 1024;
const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/bmp",
  "image/tiff",
  "image/webp",
  "image/gif",
]);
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
const INLINE_REFERENCE_KINDS = new Set(["localFile", "staged", "dataUrl"]);

const MODELS = {
  "qwen-image-3.5": {
    family: "3.5",
    maxImages: 10,
    negativePrompt: false,
    promptExtendMode: true,
    defaultPromptExtendMode: "agent",
    agentInEdit: true,
    thinking: true,
    forceRgba: true,
    consistentEdit: true,
  },
  "qwen-image-3.0-pro": {
    family: "3.0",
    maxImages: 3,
    negativePrompt: true,
    promptExtendMode: true,
    thinking: true,
  },
  "qwen-image-3.0": {
    family: "3.0",
    maxImages: 3,
    negativePrompt: true,
    promptExtendMode: true,
    thinking: true,
  },
  "qwen-image-2.1-pro": {
    family: "2.1",
    maxImages: 10,
    negativePrompt: false,
    promptExtendMode: true,
    thinking: true,
  },
  "qwen-image-2.1-turbo": {
    family: "2.1",
    maxImages: 10,
    negativePrompt: false,
    promptExtendMode: true,
    thinking: true,
  },
  "qwen-image-2.0-pro": {
    family: "2.0",
    maxImages: 3,
    negativePrompt: true,
    promptExtendMode: false,
    thinking: false,
  },
  "qwen-image-2.0": {
    family: "2.0",
    maxImages: 3,
    negativePrompt: true,
    promptExtendMode: false,
    thinking: false,
  },
};

const SIZE_PRESETS = {
  auto: "",
  "1:1-1024": "1024*1024",
  "1:1-2048": "2048*2048",
  "16:9-2k": "2688*1536",
  "9:16-2k": "1536*2688",
  "4:3-2k": "2368*1728",
  "3:4-2k": "1728*2368",
  "16:9-hd": "1920*1080",
  "9:16-hd": "1080*1920",
  custom: "",
};

function safeText(value, max = 10000) {
  return String(value ?? "").trim().slice(0, max);
}

function parseDataUrl(dataUrl) {
  const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(String(dataUrl || ""));
  if (!match) throw new Error("参考图数据格式无效");
  const mime = match[1].toLowerCase();
  if (!ALLOWED_MIME.has(mime)) throw new Error(`不支持的参考图格式：${mime}`);
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length) throw new Error("参考图为空");
  if (buffer.length > MAX_REFERENCE_BYTES) {
    throw new Error("单张参考图不能超过 10 MB");
  }
  return { mime, buffer };
}

function classifyEndpoint(endpoint) {
  const host = new URL(endpoint).hostname.toLowerCase();
  if (host === "dashscope.aliyuncs.com" || host === "dashscope-intl.aliyuncs.com") {
    return {
      endpointClass: "legacy",
      requestLimitBytes: LEGACY_REQUEST_LIMIT,
      thresholdBytes: LEGACY_FALLBACK_THRESHOLD,
    };
  }
  if (
    host.endsWith(".cn-beijing.maas.aliyuncs.com") ||
    host.endsWith(".ap-southeast-1.maas.aliyuncs.com")
  ) {
    return {
      endpointClass: "workspace",
      requestLimitBytes: WORKSPACE_REQUEST_LIMIT,
      thresholdBytes: WORKSPACE_FALLBACK_THRESHOLD,
    };
  }
  return {
    endpointClass: "custom",
    requestLimitBytes: LEGACY_REQUEST_LIMIT,
    thresholdBytes: CUSTOM_FALLBACK_THRESHOLD,
  };
}

function normalizeLocalFilePath(filePath, name, fallbackMime, index) {
  const rawPath = String(filePath || "").replace(/^["']|["']$/g, "");
  if (!rawPath || !path.isAbsolute(rawPath)) {
    throw new Error(`参考图 ${index + 1} 必须是绝对文件路径或图片 Data URL`);
  }
  const resolvedPath = path.resolve(rawPath);
  const extension = path.extname(resolvedPath).toLowerCase();
  const mime = String(fallbackMime || MIME_BY_EXTENSION[extension] || "").toLowerCase();
  if (!ALLOWED_MIME.has(mime)) {
    throw new Error(`参考图 ${index + 1} 格式不受支持：${extension || mime || "未知"}`);
  }
  let stat;
  try {
    stat = fs.statSync(resolvedPath);
  } catch {
    throw new Error(`参考图 ${index + 1} 不存在或无法访问：${resolvedPath}`);
  }
  if (!stat.isFile()) throw new Error(`参考图 ${index + 1} 不是文件：${resolvedPath}`);
  if (!stat.size) throw new Error(`参考图 ${index + 1} 为空`);
  if (stat.size > MAX_REFERENCE_BYTES) {
    throw new Error(`参考图 ${index + 1} 超过 10 MB 限制`);
  }
  return {
    kind: "localFile",
    name: safeText(name || path.basename(resolvedPath), 240),
    size: stat.size,
    bytes: stat.size,
    type: mime,
    mime,
    path: resolvedPath,
  };
}

function normalizeReference(item, index, resolveStoredReference = null) {
  const fallbackName = `图${index + 1}.png`;
  if (typeof item === "string") {
    if (/^data:/i.test(item)) {
      const parsed = parseDataUrl(item);
      return {
        kind: "dataUrl",
        name: fallbackName,
        size: parsed.buffer.length,
        bytes: parsed.buffer.length,
        type: parsed.mime,
        mime: parsed.mime,
        dataUrl: item,
      };
    }
    return normalizeLocalFilePath(item, fallbackName, "", index);
  }
  const record = item && typeof item === "object" ? item : {};
  if (record.referenceId) {
    if (!resolveStoredReference) {
      throw new Error(`无法解析参考图 ${index + 1} 的后台引用`);
    }
    return resolveStoredReference(String(record.referenceId), index);
  }
  if (record.kind === "localFile" || record.kind === "staged" || record.path) {
    return normalizeLocalFilePath(
      String(record.path || ""),
      safeText(record.name || fallbackName, 240),
      record.mime || record.type || "",
      index,
    );
  }
  const parsed = parseDataUrl(record.dataUrl);
  return {
    kind: "dataUrl",
    name: safeText(record.name || fallbackName, 240),
    size: parsed.buffer.length,
    bytes: parsed.buffer.length,
    type: parsed.mime,
    mime: parsed.mime,
    dataUrl: record.dataUrl,
  };
}

function buildEndpoint(config) {
  const custom = safeText(config?.endpoint, 500);
  if (custom) {
    let url;
    try {
      url = new URL(custom);
    } catch {
      throw new Error("自定义 Endpoint 不是有效网址");
    }
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new Error("自定义 Endpoint 必须使用 HTTPS");
    }
    return url.toString();
  }

  const region = config?.region === "ap-southeast-1" ? "ap-southeast-1" : "cn-beijing";
  const workspaceId = safeText(config?.workspaceId, 160);
  if (workspaceId) {
    if (/^https?:\/\//i.test(workspaceId)) {
      let workspaceUrl;
      try {
        workspaceUrl = new URL(workspaceId);
      } catch {
        throw new Error("业务空间专属 URL 格式无效");
      }
      const host = workspaceUrl.hostname.toLowerCase();
      const officialWorkspaceHost =
        host.endsWith(".cn-beijing.maas.aliyuncs.com") ||
        host.endsWith(".ap-southeast-1.maas.aliyuncs.com");
      if (workspaceUrl.protocol !== "https:" || !officialWorkspaceHost) {
        throw new Error("业务空间 URL 必须使用阿里云百炼官方 HTTPS 专属域名");
      }
      const normalizedPath = workspaceUrl.pathname.replace(/\/+$/, "");
      if (normalizedPath.endsWith(DASHSCOPE_PATH)) {
        return `${workspaceUrl.origin}${normalizedPath}`;
      }
      return `${workspaceUrl.origin}${DASHSCOPE_PATH}`;
    }
    if (!/^[A-Za-z0-9_-]+$/.test(workspaceId)) {
      throw new Error("业务空间 ID 格式无效");
    }
    return `https://${workspaceId}.${region}.maas.aliyuncs.com${DASHSCOPE_PATH}`;
  }
  if (region === "ap-southeast-1") {
    return `https://dashscope-intl.aliyuncs.com${DASHSCOPE_PATH}`;
  }
  return `https://dashscope.aliyuncs.com${DASHSCOPE_PATH}`;
}

function buildParameters(payload, capability) {
  const raw = payload.parameters || {};
  const parameters = {
    n: Math.max(1, Math.min(6, Number.parseInt(raw.n, 10) || 1)),
    prompt_extend: raw.promptExtend !== false,
    watermark: raw.watermark === true,
  };

  const size = safeText(raw.size, 32);
  if (size && size !== "auto") {
    if (!/^\d{3,4}\*\d{3,4}$/.test(size)) throw new Error("输出尺寸格式无效");
    const [width, height] = size.split("*").map(Number);
    const area = width * height;
    const ratio = Math.max(width, height) / Math.min(width, height);
    if (area < 512 * 512 || area > 2048 * 2048 || ratio > 8) {
      throw new Error("输出尺寸超出 DashScope 官方范围");
    }
    parameters.size = size;
  }

  if (capability.negativePrompt) {
    const negative = safeText(raw.negativePrompt, 500);
    if (negative) parameters.negative_prompt = negative;
  }

  if (capability.promptExtendMode) {
    const requestedMode = raw.promptExtendMode ?? capability.defaultPromptExtendMode ?? "direct";
    parameters.prompt_extend_mode = requestedMode === "agent" ? "agent" : "direct";
    if (
      parameters.prompt_extend_mode === "agent" &&
      payload.mode !== "text-to-image" &&
      !capability.agentInEdit
    ) {
      throw new Error("Agent 提示词改写仅支持文生图；当前模型不支持图像编辑");
    }
  }

  const forceRgba = raw.forceRgba === true;
  const consistentEdit = raw.consistentEdit === true;
  if (forceRgba && consistentEdit) {
    throw new Error("透明背景 PNG 与持续编辑不能同时开启");
  }
  if (forceRgba) {
    if (!capability.forceRgba) {
      throw new Error(`${payload.modelId || "当前模型"} 不支持透明背景 PNG 参数`);
    }
    parameters.force_rgba = true;
  }
  if (consistentEdit) {
    if (!capability.consistentEdit) {
      throw new Error(`${payload.modelId || "当前模型"} 不支持持续编辑参数`);
    }
    if (payload.mode !== "image-edit") {
      throw new Error("持续编辑仅支持图像编辑模式");
    }
    const referenceCount = Number(payload.referenceCount ?? payload.references?.length ?? 0);
    if (referenceCount < 1) {
      throw new Error("持续编辑至少需要一张 RGB 参考图");
    }
    parameters.consistent_edit = true;
  }

  if (capability.thinking && parameters.prompt_extend) {
    parameters.enable_thinking = raw.enableThinking === true;
  }

  const seedText = safeText(raw.seed, 20);
  if (seedText) {
    const seed = Number(seedText);
    if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) {
      throw new Error("随机种子必须是 0 到 2147483647 的整数");
    }
    parameters.seed = seed;
  }

  return parameters;
}

function readLocalReferenceBuffer(reference, index) {
  const filePath = String(reference.path || "");
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new Error(`参考图 ${index + 1} 已不存在或无法访问：${filePath}`);
  }
  if (!stat.isFile() || !stat.size) throw new Error(`参考图 ${index + 1} 不是有效文件`);
  if (stat.size > MAX_REFERENCE_BYTES) {
    throw new Error(`参考图 ${index + 1} 超过 10 MB 限制`);
  }
  if (stat.size !== Number(reference.size || reference.bytes || 0)) {
    throw new Error(`参考图 ${index + 1} 在准备草稿后发生变化，请重新准备并确认`);
  }
  const mime = safeText(reference.type || reference.mime || "", 100).toLowerCase();
  if (!ALLOWED_MIME.has(mime)) throw new Error(`参考图 ${index + 1} 格式不受支持`);
  return { buffer: fs.readFileSync(filePath), mime };
}

function materializeInlineReference(reference, index) {
  if (reference.kind === "dataUrl") return reference.dataUrl;
  const { buffer, mime } = readLocalReferenceBuffer(reference, index);
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

function jsonStringContentBytes(value) {
  return Buffer.byteLength(JSON.stringify(String(value || "")), "utf8") - 2;
}

function generationBodySkeleton(modelId, prompt, parameters, referenceCount) {
  const content = [
    ...Array.from({ length: referenceCount }, () => ({ image: "" })),
    { text: prompt },
  ];
  return {
    model: modelId,
    input: { messages: [{ role: "user", content }] },
    parameters,
  };
}

function buildGenerationBody(modelId, prompt, parameters, imageValues) {
  const content = [
    ...imageValues.map((image) => ({ image })),
    { text: prompt },
  ];
  return {
    model: modelId,
    input: { messages: [{ role: "user", content }] },
    parameters,
  };
}

function estimateInlineBodyBytes(modelId, prompt, references, parameters) {
  const body = generationBodySkeleton(modelId, prompt, parameters, references.length);
  let bytes = Buffer.byteLength(JSON.stringify(body), "utf8");
  for (const reference of references) {
    if (INLINE_REFERENCE_KINDS.has(reference.kind)) {
      const prefix = `data:${reference.type || reference.mime};base64,`;
      const encodedLength = reference.kind === "dataUrl"
        ? String(reference.dataUrl || "").length - Buffer.byteLength(prefix, "utf8")
        : 4 * Math.ceil(Number(reference.size || reference.bytes || 0) / 3);
      bytes += Buffer.byteLength(prefix, "utf8") + encodedLength;
    } else {
      bytes += jsonStringContentBytes(reference.url || reference.ossUrl);
    }
  }
  return bytes;
}

function buildTemporaryUploadPolicyEndpoint(config) {
  const region = config?.region === "ap-southeast-1" ? "ap-southeast-1" : "cn-beijing";
  const origin = region === "ap-southeast-1"
    ? "https://dashscope-intl.aliyuncs.com"
    : "https://dashscope.aliyuncs.com";
  return `${origin}${UPLOADS_PATH}`;
}

function buildTransportPlan(
  modelId,
  prompt,
  references,
  parameters,
  endpoint,
  uploadPolicyEndpoint,
) {
  const endpointInfo = classifyEndpoint(endpoint);
  const inlineBodyBytes = estimateInlineBodyBytes(
    modelId,
    prompt,
    references,
    parameters,
  );
  const uploadCount = references.filter((reference) =>
    INLINE_REFERENCE_KINDS.has(reference.kind),
  ).length;
  const useTemporaryFiles =
    inlineBodyBytes > endpointInfo.thresholdBytes && uploadCount > 0;
  return {
    transport: useTemporaryFiles ? "temporary-file-service" : "inline",
    inlineBodyBytes,
    thresholdBytes: endpointInfo.thresholdBytes,
    requestLimitBytes: endpointInfo.requestLimitBytes,
    endpointClass: endpointInfo.endpointClass,
    uploadCount: useTemporaryFiles ? uploadCount : 0,
    uploadPolicyEndpoint,
  };
}

function extractImages(responseJson) {
  const choices = responseJson?.output?.choices;
  if (!Array.isArray(choices)) return [];
  const output = [];
  for (const choice of choices) {
    const message = choice?.message || {};
    const parts = [
      ...(Array.isArray(message.content) ? message.content : []),
      ...(Array.isArray(message.content_parts) ? message.content_parts : []),
    ];
    for (const part of parts) {
      if (typeof part?.image === "string" && part.image) output.push(part.image);
    }
  }
  return [...new Set(output)];
}

function mimeFromSignature(buffer) {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return ["image/png", "png"];
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return ["image/jpeg", "jpg"];
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return ["image/webp", "webp"];
  }
  return ["image/png", "png"];
}

function readHistory(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readJsonObject(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(temp, file);
}

function validDownloadUrl(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? text : "";
  } catch {
    return "";
  }
}

function openSystemFileManager(directory, selectedPath = "") {
  return new Promise((resolve, reject) => {
    let command;
    let args;
    if (process.platform === "win32") {
      command = "explorer.exe";
      args = selectedPath ? [`/select,${selectedPath}`] : [directory];
    } else if (process.platform === "darwin") {
      command = "open";
      args = selectedPath ? ["-R", selectedPath] : [directory];
    } else {
      command = "xdg-open";
      args = [directory];
    }
    const child = spawn(command, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

export default (ctx) => {
  const historyDir = path.join(ctx.dataDir, "results");
  const historyFile = path.join(historyDir, "history.json");
  const preservedUrlsFile = path.join(historyDir, "preserved-urls.json");
  const referenceRegistryFile = path.join(ctx.dataDir, "references.json");
  const temporaryFileCacheFile = path.join(ctx.dataDir, "temporary-files.json");
  const stagedReferenceDir = path.join(ctx.dataDir, "staged-references");
  const resultsDir = path.resolve(ctx.__testResultsRoot || resolveConfiguredResultsRoot());
  const activeJobs = new Map();
  const preparedRequests = new Map();
  const referenceRegistry = new Map(
    Object.entries(readJsonObject(referenceRegistryFile)),
  );
  const temporaryFileCache = new Map(
    Object.entries(readJsonObject(temporaryFileCacheFile)),
  );

  function resolveConfiguredResultsRoot() {
    let configured = safeText(ctx.config?.downloadDirectory, 2000).replace(/^["']|["']$/g, "");
    if (configured.startsWith("~/") || configured.startsWith("~\\")) {
      configured = path.join(os.homedir(), configured.slice(2));
    }
    if (configured && !path.isAbsolute(configured)) {
      throw new Error("图片保存位置必须是绝对文件夹路径");
    }
    const directory = configured || path.join(os.homedir(), "Pictures", "Codex++", "qwen");
    fs.mkdirSync(directory, { recursive: true });
    return directory;
  }

  function persistReferenceRegistry() {
    const entries = [...referenceRegistry.entries()]
      .sort((left, right) =>
        String(left[1]?.createdAt || "").localeCompare(String(right[1]?.createdAt || "")),
      )
      .slice(-REFERENCE_REGISTRY_LIMIT);
    referenceRegistry.clear();
    for (const [key, value] of entries) referenceRegistry.set(key, value);
    writeJson(referenceRegistryFile, Object.fromEntries(entries));
  }

  function persistTemporaryFileCache() {
    const now = Date.now();
    for (const [key, entry] of temporaryFileCache) {
      if (!entry?.ossUrl || Date.parse(entry.expiresAt || "") <= now) {
        temporaryFileCache.delete(key);
      }
    }
    writeJson(temporaryFileCacheFile, Object.fromEntries(temporaryFileCache));
  }

  function stagedExtension(mime) {
    if (mime === "image/jpeg") return ".jpg";
    if (mime === "image/bmp") return ".bmp";
    if (mime === "image/tiff") return ".tiff";
    if (mime === "image/webp") return ".webp";
    if (mime === "image/gif") return ".gif";
    return ".png";
  }

  function stageDataUrlReference(dataUrl, name) {
    const parsed = parseDataUrl(dataUrl);
    fs.mkdirSync(stagedReferenceDir, { recursive: true });
    const targetPath = path.join(
      stagedReferenceDir,
      `${crypto.randomUUID()}${stagedExtension(parsed.mime)}`,
    );
    fs.writeFileSync(targetPath, parsed.buffer);
    return normalizeLocalFilePath(targetPath, name, parsed.mime, 0);
  }

  function registerReference(reference) {
    if (reference.referenceId && referenceRegistry.has(reference.referenceId)) {
      return referenceRegistry.get(reference.referenceId);
    }
    let stored = { ...reference };
    if (stored.kind === "dataUrl") {
      stored = stageDataUrlReference(stored.dataUrl, stored.name);
    }
    const referenceId = `ref_${crypto.randomUUID().replaceAll("-", "")}`;
    stored = {
      referenceId,
      kind: stored.kind,
      name: safeText(stored.name || "参考图", 240),
      size: Number(stored.size || stored.bytes || 0),
      bytes: Number(stored.size || stored.bytes || 0),
      type: safeText(stored.type || stored.mime || "", 100).toLowerCase(),
      mime: safeText(stored.mime || stored.type || "", 100).toLowerCase(),
      path: stored.path,
      createdAt: new Date().toISOString(),
    };
    referenceRegistry.set(referenceId, stored);
    persistReferenceRegistry();
    return stored;
  }

  function registerReferences(references) {
    return references.map((reference) => registerReference(reference));
  }

  function resolveStoredReference(referenceId, index) {
    const reference = referenceRegistry.get(String(referenceId || ""));
    if (!reference) {
      throw new Error(`参考图 ${index + 1} 的后台引用已失效，请重新添加或重新准备草稿`);
    }
    return { ...reference };
  }

  function publicReference(reference) {
    return {
      referenceId: reference.referenceId,
      kind: reference.kind,
      name: reference.name,
      bytes: reference.bytes,
      size: reference.size,
      type: reference.type,
      mime: reference.mime,
    };
  }

  function stageLocalReference(args = {}) {
    const reference = registerReference(
      stageDataUrlReference(
        String(args.dataUrl || ""),
        safeText(args.name || "参考图", 240),
      ),
    );
    return publicReference(reference);
  }

  function status() {
    let endpointMode = "missing-key";
    let endpointValid = true;
    let endpointError = "";
    let endpointClass = "legacy";
    let requestLimitBytes = LEGACY_REQUEST_LIMIT;
    let thresholdBytes = LEGACY_FALLBACK_THRESHOLD;
    try {
      const endpoint = buildEndpoint(ctx.config);
      const endpointInfo = classifyEndpoint(endpoint);
      endpointClass = endpointInfo.endpointClass;
      requestLimitBytes = endpointInfo.requestLimitBytes;
      thresholdBytes = endpointInfo.thresholdBytes;
    } catch (error) {
      endpointValid = false;
      endpointError = safeText(error?.message || error, 300);
    }
    if (safeText(ctx.config?.apiKey, 2000)) {
      endpointMode = safeText(ctx.config?.endpoint, 500)
        ? "custom"
        : safeText(ctx.config?.workspaceId, 160)
          ? "workspace"
          : "legacy";
      try {
        buildEndpoint(ctx.config);
      } catch (error) {
        endpointValid = false;
        endpointError = safeText(error?.message || error, 300);
      }
    }
    return {
      configured: Boolean(safeText(ctx.config?.apiKey, 2000)),
      endpointMode,
      endpointValid,
      endpointError,
      region: ctx.config?.region === "ap-southeast-1" ? "ap-southeast-1" : "cn-beijing",
      endpointClass,
      requestLimitBytes,
      thresholdBytes,
    };
  }

  function prepareDraft(args = {}) {
    const requestKey = String(args.requestKey ?? "").trim();
    if (!DRAFT_REQUEST_KEY_PATTERN.test(requestKey)) {
      throw new Error("requestKey 必须是随机生成的 32 位小写十六进制字符串");
    }
    const modelId = safeText(args.modelId || "qwen-image-3.5", 80);
    const capability = MODELS[modelId];
    if (!capability) throw new Error("不支持的 Qwen-Image 模型");
    const prompt = safeText(args.prompt, 20000);
    if (!prompt) throw new Error("提示词不能为空");

    let references = (Array.isArray(args.references) ? args.references : []).map(
      (item, index) => normalizeReference(item, index, resolveStoredReference),
    );
    const mode = args.mode || (references.length ? "image-edit" : "text-to-image");
    if (!["text-to-image", "image-edit"].includes(mode)) {
      throw new Error("mode 必须是 text-to-image 或 image-edit");
    }
    if (mode === "text-to-image" && references.length) {
      throw new Error("文生图模式不能传入参考图；请改用 image-edit");
    }
    if (mode === "image-edit" && !references.length) {
      throw new Error("图像编辑模式至少需要一张参考图");
    }
    if (references.length > capability.maxImages) {
      throw new Error(`${modelId} 最多支持 ${capability.maxImages} 张参考图`);
    }

    const n = args.n === undefined ? 1 : Number(args.n);
    if (!Number.isInteger(n) || n < 1 || n > 6) {
      throw new Error("生成数量 n 必须是 1 到 6 的整数");
    }
    const promptExtend = args.promptExtend !== false;
    const requestedPromptExtendMode =
      args.promptExtendMode ?? capability.defaultPromptExtendMode ?? "direct";
    if (args.promptExtendMode && !["direct", "agent"].includes(args.promptExtendMode)) {
      throw new Error("promptExtendMode 必须是 direct 或 agent");
    }
    const promptExtendMode = requestedPromptExtendMode === "agent" ? "agent" : "direct";
    if (
      promptExtendMode === "agent" &&
      (!capability.promptExtendMode || (mode !== "text-to-image" && !capability.agentInEdit))
    ) {
      throw new Error("Agent 提示词改写不受当前模型或功能模式支持");
    }
    const enableThinking = args.enableThinking === true;
    if (enableThinking && (!capability.thinking || !promptExtend)) {
      throw new Error("当前模型或参数组合不支持开启思考模式");
    }
    const negativePrompt = safeText(args.negativePrompt, 500);
    if (negativePrompt && !capability.negativePrompt) {
      throw new Error(`${modelId} 不支持反向提示词，请把限制写入正向提示词`);
    }
    const forceRgba = args.forceRgba === true;
    const consistentEdit = args.consistentEdit === true;
    if (forceRgba && consistentEdit) {
      throw new Error("透明背景 PNG 与持续编辑不能同时开启");
    }
    if (forceRgba && !capability.forceRgba) {
      throw new Error(`${modelId} 不支持透明背景 PNG 参数`);
    }
    if (consistentEdit && !capability.consistentEdit) {
      throw new Error(`${modelId} 不支持持续编辑参数`);
    }
    if (consistentEdit && mode !== "image-edit") {
      throw new Error("持续编辑仅支持图像编辑模式");
    }
    if (consistentEdit && references.length < 1) {
      throw new Error("持续编辑至少需要一张 RGB 参考图");
    }

    let sizePreset = safeText(args.sizePreset || "auto", 40);
    let customWidth = Number.parseInt(args.width, 10) || 1024;
    let customHeight = Number.parseInt(args.height, 10) || 1024;
    if (args.width !== undefined || args.height !== undefined) {
      if (args.width === undefined || args.height === undefined) {
        throw new Error("自定义尺寸必须同时提供 width 和 height");
      }
      sizePreset = "custom";
    }
    if (!(sizePreset in SIZE_PRESETS)) {
      throw new Error("不支持的 sizePreset");
    }
    if (!Number.isInteger(customWidth) || !Number.isInteger(customHeight) || customWidth < 256 || customHeight < 256) {
      throw new Error("width 和 height 必须是不小于 256 的整数");
    }
    const size = sizePreset === "custom"
      ? `${customWidth}*${customHeight}`
      : SIZE_PRESETS[sizePreset];

    const seed =
      args.seed === undefined || args.seed === null || args.seed === ""
        ? ""
        : String(args.seed);
    if (seed) {
      const numericSeed = Number(seed);
      if (!Number.isInteger(numericSeed) || numericSeed < 0 || numericSeed > 2147483647) {
        throw new Error("seed 必须是 0 到 2147483647 的整数");
      }
    }
    const watermark = args.watermark === true;

    const parameters = buildParameters(
      {
        mode,
        referenceCount: references.length,
        parameters: {
          n,
          size: size || "auto",
          promptExtend,
          promptExtendMode,
          enableThinking,
          negativePrompt,
          forceRgba,
          consistentEdit,
          seed,
          watermark,
        },
      },
      capability,
    );

    const requestFingerprint = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          modelId,
          mode,
          sizePreset,
          customWidth,
          customHeight,
          n,
          promptExtend,
          promptExtendMode,
          enableThinking,
          negativePrompt,
          forceRgba,
          consistentEdit,
          seed,
          watermark,
          prompt,
          references: references.map((reference) => ({
            kind: reference.kind,
            name: reference.name,
            size: reference.size,
            type: reference.type,
            path: reference.path || "",
            dataUrl: reference.kind === "dataUrl" ? reference.dataUrl : "",
          })),
        }),
      )
      .digest("hex");
    const existingRequest = preparedRequests.get(requestKey);
    if (existingRequest) {
      if (existingRequest.fingerprint !== requestFingerprint) {
        throw new Error("该 requestKey 已用于另一份不同参数的草稿；新请求必须生成新的 32 位随机 requestKey");
      }
      return {
        ...existingRequest.response,
        deduplicated: true,
        message: "检测到完全相同的 requestKey 与草稿参数，已复用原草稿，未重复显示确认消息框。",
      };
    }

    const draftId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const draft = {
      draftId,
      requestKey,
      createdAt,
      modelId,
      mode,
      sizePreset,
      customWidth,
      customHeight,
      n,
      promptExtend,
      promptExtendMode,
      enableThinking,
      negativePrompt,
      forceRgba,
      consistentEdit,
      seed,
      watermark,
      prompt,
      references,
    };
    references = registerReferences(draft.references);
    draft.references = references;
    const endpoint = buildEndpoint(ctx.config);
    const transportPlan = buildTransportPlan(
      draft.modelId,
      draft.prompt,
      draft.references,
      parameters,
      endpoint,
      ctx.__testUploadPolicyEndpoint || buildTemporaryUploadPolicyEndpoint(ctx.config),
    );
    const summary = {
      draftId,
      requestKey,
      modelId,
      mode,
      size: size || "auto",
      n,
      promptExtend,
      promptExtendMode,
      enableThinking,
      forceRgba,
      consistentEdit,
      referenceCount: references.length,
      prompt,
      transport: transportPlan.transport,
      inlineBodyBytes: transportPlan.inlineBodyBytes,
      thresholdBytes: transportPlan.thresholdBytes,
      requestLimitBytes: transportPlan.requestLimitBytes,
      endpointClass: transportPlan.endpointClass,
      uploadCount: transportPlan.uploadCount,
    };
    const response = {
      requestKey,
      draftId,
      createdAt,
      draft: {
        ...draft,
        references: references.map(publicReference),
      },
      summary,
      message:
        transportPlan.transport === "temporary-file-service"
          ? `参数已填写并在当前 Codex 会话中显示确认消息框。预计请求体 ${(transportPlan.inlineBodyBytes / 1048576).toFixed(2)} MiB，超过当前 Endpoint 的 ${(transportPlan.thresholdBytes / 1048576).toFixed(0)} MiB 阈值；用户确认后会先把 ${transportPlan.uploadCount} 张本地参考图上传到百炼临时存储，再提交 oss:// 引用。`
          : `参数已填写并在当前 Codex 会话中显示确认消息框。预计请求体 ${(transportPlan.inlineBodyBytes / 1048576).toFixed(2)} MiB，不超过当前 Endpoint 的 ${(transportPlan.thresholdBytes / 1048576).toFixed(0)} MiB 阈值，确认后会直接内联提交。`,
    };
    preparedRequests.set(requestKey, {
      fingerprint: requestFingerprint,
      requestKey,
      draftId,
      createdAt,
      response,
    });
    while (preparedRequests.size > PREPARED_REQUEST_LIMIT) {
      preparedRequests.delete(preparedRequests.keys().next().value);
    }
    ctx.emit("draft/prepared", {
      requestKey,
      draftId,
      createdAt,
      draft: {
        ...draft,
        references: references.map(publicReference),
      },
      summary,
    });
    return {
      ...response,
      deduplicated: false,
    };
  }

  function validatePayload(payload) {
    const modelId = safeText(payload?.modelId, 80);
    const capability = MODELS[modelId];
    if (!capability) throw new Error("不支持的 Qwen-Image 模型");
    const mode = payload?.mode === "image-edit" ? "image-edit" : "text-to-image";
    const prompt = safeText(payload?.prompt, 20000);
    if (!prompt) throw new Error("请输入提示词");
    const rawReferences = mode === "image-edit" && Array.isArray(payload?.references)
      ? payload.references
      : [];
    const references = rawReferences.map((item, index) =>
      normalizeReference(item, index, resolveStoredReference),
    );
    if (mode === "image-edit" && references.length < 1) {
      throw new Error("图像编辑至少需要一张参考图");
    }
    if (references.length > capability.maxImages) {
      throw new Error(`${modelId} 最多支持 ${capability.maxImages} 张参考图`);
    }
    const storedReferences = registerReferences(references);
    const parameters = buildParameters(
      {
        ...payload,
        modelId,
        mode,
        references,
      },
      capability,
    );
    const endpoint = buildEndpoint(ctx.config);
    const transportPlan = buildTransportPlan(
      modelId,
      prompt,
      storedReferences,
      parameters,
      endpoint,
      ctx.__testUploadPolicyEndpoint || buildTemporaryUploadPolicyEndpoint(ctx.config),
    );
    return {
      modelId,
      capability,
      mode,
      prompt,
      references: storedReferences,
      parameters,
      endpoint,
      transportPlan,
    };
  }

  function downloadExpiryFor(result) {
    const createdAt = Date.parse(result?.createdAt || "");
    return Number.isFinite(createdAt) ? createdAt + RESULT_DOWNLOAD_TTL_MS : 0;
  }

  function removeTaskDirectory(root, jobId) {
    const name = path.basename(String(jobId || ""));
    const rootPath = path.resolve(root);
    const target = path.resolve(rootPath, name);
    const rootPrefix = `${rootPath}${path.sep}`;
    if (
      !name ||
      name !== String(jobId) ||
      target === rootPath ||
      !target.startsWith(rootPrefix)
    ) {
      return false;
    }
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    return true;
  }

  function removeRecordFiles(jobId) {
    removeTaskDirectory(resultsDir, jobId);
    removeTaskDirectory(historyDir, jobId);
  }

  function archivedUrlsFor(record, expiresAt, now = Date.now()) {
    if (!expiresAt || expiresAt <= now) return null;
    const images = (record.images || [])
      .map((image, position) => ({
        index: Number.isInteger(Number(image?.index)) ? Number(image.index) : position,
        sourceUrl: validDownloadUrl(image?.sourceUrl),
      }))
      .filter((image) => image.sourceUrl);
    if (!images.length) return null;
    return {
      jobId: record.jobId,
      createdAt: record.createdAt || "",
      completedAt: record.completedAt || "",
      downloadExpiresAt: new Date(expiresAt).toISOString(),
      images,
    };
  }

  function publicPreservedUrl(entry) {
    const expiresAt = Date.parse(entry?.downloadExpiresAt || "");
    return {
      ...entry,
      downloadAvailable: Boolean(Number.isFinite(expiresAt) && Date.now() < expiresAt),
    };
  }

  function ensureResultFile(item, image) {
    const safeName = path.basename(String(image?.file || ""));
    if (!safeName) throw new Error("没有找到对应图片文件");
    const directory = path.join(resultsDir, item.jobId);
    const file = path.join(directory, safeName);
    if (fs.existsSync(file)) return file;
    const legacy = path.join(historyDir, item.jobId, safeName);
    if (!fs.existsSync(legacy)) throw new Error("结果文件已被清理");
    fs.mkdirSync(directory, { recursive: true });
    fs.copyFileSync(legacy, file, fs.constants.COPYFILE_EXCL);
    return file;
  }

  function readResultImage(history, jobId, index) {
    const item = history.find((entry) => entry?.jobId === jobId);
    if (!item) throw new Error("没有找到这次生成记录");
    const image = item.images?.[Number(index)];
    if (!image) throw new Error("没有找到对应图片");
    const file = ensureResultFile(item, image);
    const buffer = fs.readFileSync(file);
    return {
      item,
      image,
      buffer,
      dataUrl: `data:${image.mime || "image/png"};base64,${buffer.toString("base64")}`,
      fileName: path.basename(file),
    };
  }

  function readDownloadableImage(jobId, index) {
    const safeJob = safeText(jobId, 80);
    const history = readHistory(historyFile);
    const item = history.find((entry) => entry?.jobId === safeJob);
    if (!item) throw new Error("没有找到这次生成记录");
    const expiresAt = downloadExpiryFor(item);
    if (!expiresAt || Date.now() >= expiresAt) {
      throw new Error("图片下载链接已超过 24 小时有效期");
    }
    const result = readResultImage(history, safeJob, index);
    return { ...result, expiresAt };
  }

  function resolveDownloadDirectory() {
    fs.mkdirSync(resultsDir, { recursive: true });
    return resultsDir;
  }

  function downloadTargetName(modelId, jobId, index, sourceFileName) {
    const extension = path.extname(sourceFileName) || ".png";
    const safeModel = safeText(modelId, 60).replace(/[^A-Za-z0-9._-]/g, "_") || "qwen-image";
    const base = `${safeModel}_${safeText(jobId, 16)}_${String(index + 1).padStart(2, "0")}`;
    return `${base}${extension}`;
  }

  function uniqueMaskDestination(directory) {
    const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const base = `qwen-image-mask_${stamp}`;
    let destination = path.join(directory, `${base}.png`);
    let suffix = 2;
    while (fs.existsSync(destination)) {
      destination = path.join(directory, `${base}_${suffix}.png`);
      suffix += 1;
    }
    return destination;
  }

  async function downloadImage(source, destination, signal) {
    let buffer;
    let declaredMime = "";
    if (/^data:/i.test(source)) {
      const parsed = parseDataUrl(source);
      buffer = parsed.buffer;
      declaredMime = parsed.mime;
    } else {
      const url = new URL(source);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("结果图片地址协议无效");
      }
      const response = await fetch(url, { signal, redirect: "follow" });
      if (!response.ok) throw new Error(`下载生成结果失败（HTTP ${response.status}）`);
      buffer = Buffer.from(await response.arrayBuffer());
      declaredMime = response.headers.get("content-type")?.split(";")[0] || "";
      if (buffer.length > 40 * 1024 * 1024) throw new Error("生成结果文件异常过大");
    }
    const [detectedMime, extension] = mimeFromSignature(buffer);
    const mime = detectedMime || declaredMime || "image/png";
    const file = extension === "png" ? destination : destination.replace(/\.png$/i, `.${extension}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buffer);
    return { file, mime, fileName: path.basename(file), bytes: buffer.length };
  }

  function uploadFileName(reference, buffer, mime, index) {
    const original = path.basename(String(reference.name || "reference"));
    const extension = path.extname(original) || stagedExtension(mime);
    const stem = safeText(path.basename(original, path.extname(original)), 80)
      .replace(/[^A-Za-z0-9._-]/g, "_") || "reference";
    const hash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 12);
    return `${stem}-${hash}-${index + 1}${extension.toLowerCase()}`;
  }

  async function getTemporaryUploadPolicy(modelId, plan, signal) {
    const policyUrl = new URL(plan.uploadPolicyEndpoint);
    policyUrl.searchParams.set("action", "getPolicy");
    policyUrl.searchParams.set("model", modelId);
    const response = await fetch(policyUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${safeText(ctx.config?.apiKey, 2000)}`,
        "Content-Type": "application/json",
      },
      signal,
    });
    const raw = await response.text();
    let json = null;
    try {
      json = JSON.parse(raw);
    } catch {
      // Keep raw response as the fallback error below.
    }
    const data = json?.data;
    if (
      !response.ok ||
      json?.code ||
      !data?.upload_host ||
      !data?.upload_dir ||
      !data?.oss_access_key_id ||
      !data?.signature ||
      !data?.policy
    ) {
      throw new Error(
        `获取百炼临时存储上传凭证失败：${safeText(json?.message || raw || `HTTP ${response.status}`, 1200)}`,
      );
    }
    return data;
  }

  async function uploadTemporaryReference(reference, index, modelId, plan, signal) {
    const { buffer, mime } = readLocalReferenceBuffer(reference, index);
    const contentHash = crypto.createHash("sha256").update(buffer).digest("hex");
    const cacheKey = `${modelId}:${contentHash}`;
    const cached = temporaryFileCache.get(cacheKey);
    if (
      cached?.ossUrl &&
      Date.parse(cached.expiresAt || "") > Date.now() &&
      cached.modelId === modelId &&
      cached.bytes === buffer.length
    ) {
      return cached.ossUrl;
    }

    const policy = await getTemporaryUploadPolicy(modelId, plan, signal);
    const uploadName = uploadFileName(reference, buffer, mime, index);
    const key = `${policy.upload_dir}/${uploadName}`;
    const form = new FormData();
    form.append("OSSAccessKeyId", String(policy.oss_access_key_id));
    form.append("Signature", String(policy.signature));
    form.append("policy", String(policy.policy));
    form.append("x-oss-object-acl", String(policy.x_oss_object_acl || ""));
    form.append("x-oss-forbid-overwrite", String(policy.x_oss_forbid_overwrite || "true"));
    form.append("key", key);
    form.append("success_action_status", "200");
    form.append("file", new Blob([buffer], { type: mime }), uploadName);
    const response = await fetch(String(policy.upload_host), {
      method: "POST",
      body: form,
      signal,
    });
    if (response.status !== 200) {
      const raw = await response.text();
      throw new Error(
        `参考图 ${index + 1} 上传百炼临时存储失败：${safeText(raw || `HTTP ${response.status}`, 1200)}`,
      );
    }
    const ossUrl = `oss://${key}`;
    temporaryFileCache.set(cacheKey, {
      modelId,
      ossUrl,
      bytes: buffer.length,
      uploadedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + TEMPORARY_FILE_CACHE_TTL_MS).toISOString(),
    });
    persistTemporaryFileCache();
    return ossUrl;
  }

  async function prepareGenerationImages(validated, jobId, signal) {
    const plan = validated.transportPlan;
    if (plan.transport !== "temporary-file-service") {
      return {
        imageValues: validated.references.map((reference, index) =>
          materializeInlineReference(reference, index),
        ),
        usedTemporaryFiles: false,
      };
    }

    let completed = 0;
    ctx.emit("generation:update", {
      jobId,
      status: "uploading",
      stage: `请求体预计 ${(plan.inlineBodyBytes / 1048576).toFixed(2)} MiB，超过 ${(plan.thresholdBytes / 1048576).toFixed(0)} MiB；正在上传 ${plan.uploadCount} 张参考图`,
      completed,
      total: plan.uploadCount,
    });
    const imageValues = await Promise.all(
      validated.references.map(async (reference, index) => {
        const ossUrl = await uploadTemporaryReference(
          reference,
          index,
          validated.modelId,
          plan,
          signal,
        );
        completed += 1;
        ctx.emit("generation:update", {
          jobId,
          status: "uploading",
          stage: `正在上传参考图到百炼临时存储（${completed} / ${plan.uploadCount}）`,
          completed,
          total: plan.uploadCount,
        });
        return ossUrl;
      }),
    );
    return { imageValues, usedTemporaryFiles: true };
  }

  async function runGeneration(jobId, validated) {
    const startedAt = Date.now();
    const controller = new AbortController();
    activeJobs.set(jobId, controller);
    const timeoutSeconds = Math.max(30, Math.min(600, Number(ctx.config?.timeoutSeconds) || 300));
    const timeout = setTimeout(() => controller.abort(new Error("请求超时")), timeoutSeconds * 1000);
    let generationFetchStarted = false;
    try {
      const apiKey = safeText(ctx.config?.apiKey, 2000);
      if (!apiKey) throw new Error("尚未配置百炼 API Key，请在 Codex++ 管理器的拓展设置中填写");
      const preparedImages = await prepareGenerationImages(
        validated,
        jobId,
        controller.signal,
      );
      const body = buildGenerationBody(
        validated.modelId,
        validated.prompt,
        validated.parameters,
        preparedImages.imageValues,
      );
      const serializedBody = JSON.stringify(body);
      const bodyBytes = Buffer.byteLength(serializedBody, "utf8");
      if (
        !preparedImages.usedTemporaryFiles &&
        bodyBytes > validated.transportPlan.thresholdBytes
      ) {
        throw new Error(
          `请求体 ${(bodyBytes / 1048576).toFixed(2)} MiB 超过当前 Endpoint 的 ${(validated.transportPlan.thresholdBytes / 1048576).toFixed(0)} MiB 安全阈值`,
        );
      }

      ctx.emit("generation:update", {
        jobId,
        status: "requesting",
        stage: preparedImages.usedTemporaryFiles
          ? "临时文件已就绪，正在调用 DashScope…"
          : "请求体未超过阈值，正在直接内联调用 DashScope…",
        transport: validated.transportPlan.transport,
        inlineBodyBytes: validated.transportPlan.inlineBodyBytes,
      });
      generationFetchStarted = true;
      const response = await fetch(validated.endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(preparedImages.usedTemporaryFiles
            ? { "X-DashScope-OssResourceResolve": "enable" }
            : {}),
        },
        body: serializedBody,
        signal: controller.signal,
      });
      const rawText = await response.text();
      let json;
      try {
        json = JSON.parse(rawText);
      } catch {
        json = null;
      }
      if (!response.ok || json?.code) {
        const message = safeText(json?.message || rawText || `HTTP ${response.status}`, 1200);
        const code = safeText(json?.code || `HTTP_${response.status}`, 120);
        const requestId = safeText(json?.request_id || response.headers.get("x-request-id"), 160);
        throw Object.assign(new Error(message || "DashScope 请求失败"), { code, requestId, status: response.status });
      }

      const imageSources = extractImages(json);
      if (!imageSources.length) throw new Error("DashScope 未返回图片结果");
      ctx.emit("generation:update", { jobId, status: "downloading", total: imageSources.length });

      const jobDir = path.join(resultsDir, jobId);
      fs.mkdirSync(jobDir, { recursive: true });
      const images = [];
      for (let index = 0; index < imageSources.length; index += 1) {
        const saved = await downloadImage(imageSources[index], path.join(jobDir, `${String(index + 1).padStart(2, "0")}.png`), controller.signal);
        images.push({
          index,
          file: path.basename(saved.file),
          mime: saved.mime,
          bytes: saved.bytes,
          sourceUrl: imageSources[index],
          width: json?.usage?.width || json?.usage?.output_width || null,
          height: json?.usage?.height || json?.usage?.output_height || null,
        });
        ctx.emit("generation:update", { jobId, status: "downloading", completed: index + 1, total: imageSources.length });
      }

      const result = {
        jobId,
        createdAt: new Date().toISOString(),
        elapsedMs: Date.now() - startedAt,
        modelId: validated.modelId,
        mode: validated.mode,
        prompt: validated.prompt,
        parameters: validated.parameters,
        referenceCount: validated.references.length,
        transport: validated.transportPlan.transport,
        inlineBodyBytes: validated.transportPlan.inlineBodyBytes,
        requestBodyBytes: bodyBytes,
        uploadedReferenceCount: validated.transportPlan.uploadCount,
        requestId: safeText(json?.request_id, 160),
        usage: json?.usage || null,
        images,
      };
      const history = [result, ...readHistory(historyFile).filter((item) => item?.jobId !== jobId)];
      writeJson(historyFile, history);
      ctx.emit("generation:update", { jobId, status: "completed", result });
      return result;
    } catch (error) {
      const aborted = controller.signal.aborted;
      const timedOut = aborted && controller.signal.reason?.message === "请求超时";
      const beforeGeneration = !generationFetchStarted;
      const failure = {
        jobId,
        status: "failed",
        code: error?.code || (timedOut ? "TIMEOUT" : aborted ? "ABORTED" : "REQUEST_FAILED"),
        message:
          beforeGeneration && aborted
            ? timedOut
              ? "在参考图上传阶段等待超时；尚未提交 DashScope 生成请求。"
              : "已取消参考图上传；尚未提交 DashScope 生成请求。"
            : timedOut
              ? `请求超过 ${timeoutSeconds} 秒，已取消`
              : aborted
                ? "已取消生成"
                : safeText(error?.message || error, 1200),
        requestId: error?.requestId || "",
      };
      ctx.emit("generation:update", failure);
      return failure;
    } finally {
      clearTimeout(timeout);
      activeJobs.delete(jobId);
    }
  }

  ctx.provide?.("qwenImageDraft", { prepareDraft });

  return {
    getStatus() {
      return status();
    },

    stageLocalReference,

    previewTransport(payload = {}) {
      return validatePayload(payload).transportPlan;
    },

    startGeneration(payload) {
      const validated = validatePayload(payload);
      const jobId = crypto.randomUUID();
      ctx.emit("generation:update", { jobId, status: "queued" });
      void runGeneration(jobId, validated);
      return {
        jobId,
        transport: validated.transportPlan.transport,
        inlineBodyBytes: validated.transportPlan.inlineBodyBytes,
        thresholdBytes: validated.transportPlan.thresholdBytes,
        uploadCount: validated.transportPlan.uploadCount,
      };
    },

    cancelGeneration({ jobId }) {
      const controller = activeJobs.get(safeText(jobId, 80));
      if (!controller) return false;
      controller.abort(new Error("用户取消"));
      return true;
    },

    getImage({ jobId, index = 0 }) {
      const image = readDownloadableImage(jobId, index);
      return { dataUrl: image.dataUrl, fileName: image.fileName, expiresAt: image.expiresAt };
    },

    saveDownload({ jobId, index = 0, confirmed = false }) {
      const image = readDownloadableImage(jobId, index);
      const directory = path.join(resolveDownloadDirectory(), image.item.jobId);
      fs.mkdirSync(directory, { recursive: true });
      const targetName = downloadTargetName(
        image.item.modelId,
        image.item.jobId,
        Number(index),
        image.fileName,
      );
      const destination = path.join(directory, targetName);
      const existingFiles = fs
        .readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
      if (confirmed !== true && existingFiles.length) {
        return {
          requiresConfirmation: true,
          directory,
          path: destination,
          fileName: targetName,
          existingFiles,
          expiresAt: image.expiresAt,
        };
      }
      fs.writeFileSync(destination, image.buffer);
      return {
        requiresConfirmation: false,
        path: destination,
        directory,
        fileName: path.basename(destination),
        bytes: image.buffer.length,
        expiresAt: image.expiresAt,
      };
    },

    saveMask({ dataUrl }) {
      const parsed = parseDataUrl(dataUrl);
      if (parsed.mime !== "image/png") throw new Error("蒙版文件必须是 PNG 格式");
      const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (parsed.buffer.length < 24 || !parsed.buffer.subarray(0, 8).equals(signature)) {
        throw new Error("蒙版 PNG 数据无效");
      }
      if (parsed.buffer.length > 64 * 1024 * 1024) throw new Error("蒙版文件异常过大");
      const directory = path.join(resolveDownloadDirectory(), "masks");
      fs.mkdirSync(directory, { recursive: true });
      const destination = uniqueMaskDestination(directory);
      fs.writeFileSync(destination, parsed.buffer, { flag: "wx" });
      return {
        path: destination,
        directory,
        fileName: path.basename(destination),
        bytes: parsed.buffer.length,
      };
    },

    getPreview({ jobId, index = 0 }) {
      const safeJob = safeText(jobId, 80);
      const history = readHistory(historyFile);
      const image = readResultImage(history, safeJob, index);
      return {
        dataUrl: image.dataUrl,
        fileName: image.fileName,
        expiresAt: downloadExpiryFor(image.item),
      };
    },

    deleteHistory({ jobIds = [] } = {}) {
      const requestedIds = [
        ...new Set(
          (Array.isArray(jobIds) ? jobIds : [])
            .map((jobId) => safeText(jobId, 80))
            .filter(Boolean),
        ),
      ];
      if (!requestedIds.length) throw new Error("请选择要删除的生成记录");

      const history = readHistory(historyFile);
      const records = new Map(history.map((item) => [item?.jobId, item]));
      const deletableIds = requestedIds.filter(
        (jobId) => records.has(jobId) && !activeJobs.has(jobId),
      );
      if (!deletableIds.length) throw new Error("所选生成记录不存在或仍在生成中");

      const now = Date.now();
      const preserved = readHistory(preservedUrlsFile);
      const preservedByJob = new Map(preserved.map((item) => [item?.jobId, item]));
      let preservedUrlCount = 0;
      for (const jobId of deletableIds) {
        const record = records.get(jobId);
        const archived = archivedUrlsFor(record, downloadExpiryFor(record), now);
        if (archived) {
          preservedByJob.set(jobId, archived);
          preservedUrlCount += 1;
        } else {
          preservedByJob.delete(jobId);
        }
      }

      for (const jobId of deletableIds) removeRecordFiles(jobId);
      writeJson(
        preservedUrlsFile,
        [...preservedByJob.values()].slice(0, 2000),
      );
      const deletableSet = new Set(deletableIds);
      const remaining = history.filter((item) => !deletableSet.has(item?.jobId));
      writeJson(historyFile, remaining);
      return {
        deletedIds: deletableIds,
        deletedCount: deletableIds.length,
        skippedIds: requestedIds.filter((jobId) => !deletableSet.has(jobId)),
        preservedUrlCount,
        remainingCount: remaining.length,
      };
    },

    getPreservedUrls() {
      const items = readHistory(preservedUrlsFile).map(publicPreservedUrl);
      return {
        items,
        total: items.length,
        available: items.filter((item) => item.downloadAvailable).length,
      };
    },

    async openResultFolder({ jobId }) {
      const safeJob = safeText(jobId, 80);
      const history = readHistory(historyFile);
      const item = history.find((entry) => entry?.jobId === safeJob);
      if (!item) throw new Error("没有找到这次生成记录");
      const directory = path.join(resultsDir, item.jobId);
      const firstImage = item.images?.[0];
      const candidate = firstImage ? ensureResultFile(item, firstImage) : "";
      fs.mkdirSync(directory, { recursive: true });
      const selectedPath = candidate && fs.existsSync(candidate) ? candidate : "";
      await openSystemFileManager(directory, selectedPath);
      return {
        ok: true,
        directory,
        selectedPath,
      };
    },

    getHistoryPage({ offset = 0, limit = 12 } = {}) {
      const history = readHistory(historyFile);
      const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
      const safeLimit = Math.max(1, Math.min(500, Number.parseInt(limit, 10) || 12));
      const items = history.slice(safeOffset, safeOffset + safeLimit).map((item) => {
        const expiresAt = downloadExpiryFor(item);
        return {
          ...item,
          downloadExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : "",
          downloadAvailable: Boolean(expiresAt && Date.now() < expiresAt),
        };
      });
      return {
        items,
        total: history.length,
        offset: safeOffset,
        limit: safeLimit,
        hasMore: safeOffset + items.length < history.length,
      };
    },

    getHistory({ limit = 8 } = {}) {
      return readHistory(historyFile)
        .slice(0, Math.max(1, Math.min(20, Number(limit) || 8)))
        .map((item) => {
          const expiresAt = downloadExpiryFor(item);
          return {
            ...item,
            downloadExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : "",
            downloadAvailable: Boolean(expiresAt && Date.now() < expiresAt),
          };
        });
    },
  };
};
