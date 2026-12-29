import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { spawn } from "node:child_process";

const DASHSCOPE_PATH = "/api/v1/services/aigc/multimodal-generation/generation";
const RESULT_DOWNLOAD_TTL_MS = 24 * 60 * 60 * 1000;
const DRAFT_REQUEST_KEY_PATTERN = /^[0-9a-f]{32}$/;
const PREPARED_REQUEST_LIMIT = 100;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/bmp",
  "image/tiff",
  "image/webp",
  "image/gif",
]);

const MODELS = {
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
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error("单张参考图不能超过 10 MB");
  }
  return { mime, buffer };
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
    parameters.prompt_extend_mode = raw.promptExtendMode === "agent" ? "agent" : "direct";
    if (parameters.prompt_extend_mode === "agent" && payload.mode !== "text-to-image") {
      throw new Error("Agent 提示词改写仅支持文生图");
    }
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
  const resultsDir = path.resolve(ctx.__testResultsRoot || resolveConfiguredResultsRoot());
  const activeJobs = new Map();
  const preparedRequests = new Map();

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

  function status() {
    let endpointMode = "missing-key";
    let endpointValid = true;
    let endpointError = "";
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
    };
  }

  function prepareDraft(args = {}) {
    const requestKey = String(args.requestKey ?? "").trim();
    if (!DRAFT_REQUEST_KEY_PATTERN.test(requestKey)) {
      throw new Error("requestKey 必须是随机生成的 32 位小写十六进制字符串");
    }
    const modelId = safeText(args.modelId || "qwen-image-2.1-pro", 80);
    const capability = MODELS[modelId];
    if (!capability) throw new Error("不支持的 Qwen-Image 模型");
    const prompt = safeText(args.prompt, 20000);
    if (!prompt) throw new Error("提示词不能为空");

    const references = (Array.isArray(args.references) ? args.references : []).map((item, index) => {
      const reference = typeof item === "string" ? { name: `图${index + 1}`, dataUrl: item } : item || {};
      const parsed = parseDataUrl(reference.dataUrl);
      return {
        name: safeText(reference.name || `图${index + 1}.png`, 240),
        size: parsed.buffer.length,
        type: parsed.mime,
        dataUrl: reference.dataUrl,
      };
    });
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
    const promptExtendMode = args.promptExtendMode === "agent" ? "agent" : "direct";
    if (args.promptExtendMode && !["direct", "agent"].includes(args.promptExtendMode)) {
      throw new Error("promptExtendMode 必须是 direct 或 agent");
    }
    if (promptExtendMode === "agent" && (!capability.promptExtendMode || mode !== "text-to-image")) {
      throw new Error("Agent 提示词改写仅支持支持该能力的模型进行文生图");
    }
    const enableThinking = args.enableThinking === true;
    if (enableThinking && (!capability.thinking || !promptExtend)) {
      throw new Error("当前模型或参数组合不支持开启思考模式");
    }
    const negativePrompt = safeText(args.negativePrompt, 500);
    if (negativePrompt && !capability.negativePrompt) {
      throw new Error(`${modelId} 不支持反向提示词，请把限制写入正向提示词`);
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

    buildParameters(
      {
        mode,
        parameters: {
          n,
          size: size || "auto",
          promptExtend,
          promptExtendMode,
          enableThinking,
          negativePrompt,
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
          seed,
          watermark,
          prompt,
          references: references.map((reference) => ({
            name: reference.name,
            size: reference.size,
            type: reference.type,
            dataUrl: reference.dataUrl,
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
      seed,
      watermark,
      prompt,
      references,
    };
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
      referenceCount: references.length,
      prompt,
    };
    const response = {
      requestKey,
      draftId,
      createdAt,
      draft: {
        ...draft,
        references: references.map(({ name, size: bytes, type }) => ({ name, bytes, type })),
      },
      summary,
      message: "参数已填写并在当前 Codex 会话中显示确认消息框。用户可以选择直接生成，或打开插件继续修改。",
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
    ctx.emit("draft/prepared", { requestKey, draftId, createdAt, draft, summary });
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
    const references = mode === "image-edit" && Array.isArray(payload?.references) ? payload.references : [];
    if (mode === "image-edit" && references.length < 1) {
      throw new Error("图像编辑至少需要一张参考图");
    }
    if (references.length > capability.maxImages) {
      throw new Error(`${modelId} 最多支持 ${capability.maxImages} 张参考图`);
    }
    const parsedReferences = references.map((item) => parseDataUrl(item?.dataUrl));
    const parameters = buildParameters(payload, capability);
    return { modelId, capability, mode, prompt, parsedReferences, parameters };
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

  async function runGeneration(jobId, validated) {
    const startedAt = Date.now();
    const controller = new AbortController();
    activeJobs.set(jobId, controller);
    const timeoutSeconds = Math.max(30, Math.min(600, Number(ctx.config?.timeoutSeconds) || 300));
    const timeout = setTimeout(() => controller.abort(new Error("请求超时")), timeoutSeconds * 1000);
    try {
      const apiKey = safeText(ctx.config?.apiKey, 2000);
      if (!apiKey) throw new Error("尚未配置百炼 API Key，请在 Codex++ 管理器的拓展设置中填写");
      const endpoint = buildEndpoint(ctx.config);
      const content = [
        ...validated.parsedReferences.map(({ mime, buffer }) => ({
          image: `data:${mime};base64,${buffer.toString("base64")}`,
        })),
        { text: validated.prompt },
      ];
      const body = {
        model: validated.modelId,
        input: { messages: [{ role: "user", content }] },
        parameters: validated.parameters,
      };

      ctx.emit("generation:update", { jobId, status: "requesting" });
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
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
        referenceCount: validated.parsedReferences.length,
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
      const failure = {
        jobId,
        status: "failed",
        code: error?.code || (timedOut ? "TIMEOUT" : aborted ? "ABORTED" : "REQUEST_FAILED"),
        message: timedOut ? `请求超过 ${timeoutSeconds} 秒，已取消` : aborted ? "已取消生成" : safeText(error?.message || error, 1200),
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

    startGeneration(payload) {
      const validated = validatePayload(payload);
      const jobId = crypto.randomUUID();
      ctx.emit("generation:update", { jobId, status: "queued" });
      void runGeneration(jobId, validated);
      return { jobId };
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
